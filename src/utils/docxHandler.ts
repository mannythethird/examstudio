import mammoth from 'mammoth';
import { applyDeterministicRules, buildFallbackEducatorTxt } from './docxRulesEngine';
import { convertManuscriptHtmlToEducatorTxt } from './manuscriptParser';
import { getAiHeaders } from './apiKey';

export interface DocxAuditReport {
  logicSteps: string[];
  aiSteps: string[];
  logicPercentage: number;
  aiPercentage: number;
  qaFlags: string[];
  isPreformatted?: boolean;
}

export interface DeveloperDiagnosticData {
  timestamp: string;
  filename: string;
  fileSizeBytes: number;
  rawTextLength: number;
  rawHtmlLength: number;
  rawTextSnippet: string;
  rawHtmlSnippet: string;
  clientRulesApplied: string[];
  convertedMathCardsCount: number;
  preprocessedSnippet: string;
  serverResponseEducatorTxt: string;
  serverAudit: any;
  error?: string;
}

export interface ProcessedFileResult {
  text: string;
  audit?: DocxAuditReport;
  diagnostic?: DeveloperDiagnosticData;
}

export async function processUploadedFile(
  file: File,
  onStatusUpdate?: (status: string) => void,
  repoFolder: string = 'educator_apstats_v27'
): Promise<ProcessedFileResult> {
  const fileName = file.name.toLowerCase();

  // If it's a DOCX or DOC file
  if (fileName.endsWith('.docx') || fileName.endsWith('.doc')) {
    onStatusUpdate?.('Reading .docx file structure & applying deterministic rules...');
    const arrayBuffer = await file.arrayBuffer();

    // 1. Extract raw text & HTML using mammoth (Pure Deterministic Logic)
    const rawTextResult = await mammoth.extractRawText({ arrayBuffer });
    const rawText = rawTextResult.value || '';

    const htmlResult = await mammoth.convertToHtml({ arrayBuffer });
    const rawHtml = htmlResult.value || '';

    // Run local deterministic rules engine first
    const ruleResult = applyDeterministicRules(rawText, rawHtml);

    // Check if the file already contains flat-file Educator syntax
    if (
      rawText.includes('mc:radio:') ||
      rawText.includes('mc:check:') ||
      rawText.includes('tf:') ||
      rawText.includes('###') ||
      rawText.includes('#^')
    ) {
      onStatusUpdate?.('Detected pre-formatted Educator code in .docx');
      return {
        text: rawText,
        audit: {
          logicSteps: [
            'DOCX ZIP archive extracted via Mammoth.js',
            'Pre-formatted Educator syntax detected (mc:radio:, ###, #^)',
            'Direct deterministic text pass-through'
          ],
          aiSteps: [],
          logicPercentage: 100,
          aiPercentage: 0,
          qaFlags: ['100% Deterministic bypass — direct Educator format detected'],
          isPreformatted: true
        }
      };
    }

    // 2. Try the deterministic manuscript parser: it recognizes the fixed
    // FLVS manuscript layout (spec table + Group/Question blocks) and
    // converts it directly, with no AI call, when every question the spec
    // table expects was successfully accounted for.
    onStatusUpdate?.('Attempting deterministic manuscript parsing...');
    const manuscriptResult = convertManuscriptHtmlToEducatorTxt(rawHtml, repoFolder);
    if (
      manuscriptResult.success &&
      manuscriptResult.warnings.length === 0 &&
      manuscriptResult.questionCount === manuscriptResult.expectedQuestionCount
    ) {
      onStatusUpdate?.('Conversion completed successfully (deterministic)!');
      return {
        text: manuscriptResult.text,
        audit: {
          logicSteps: [
            'DOCX ZIP archive extracted via Mammoth.js',
            'Recognized fixed FLVS manuscript layout (spec table + Group/Question blocks)',
            `Deterministically converted all ${manuscriptResult.questionCount} questions - no AI call needed`
          ],
          aiSteps: [],
          logicPercentage: 100,
          aiPercentage: 0,
          qaFlags: ['100% Deterministic conversion — manuscript parser matched every expected question']
        }
      };
    }

    // 3. Otherwise, send raw text/HTML and pre-processed rules to AI conversion pipeline
    onStatusUpdate?.('AI Converting manuscript .docx to Educator .txt...');
    try {
      const response = await fetch('/api/ai/convert-docx', {
        method: 'POST',
        headers: getAiHeaders(),
        body: JSON.stringify({
          filename: file.name,
          rawText,
          rawHtml,
          preprocessedText: ruleResult.transformedText,
          clientLogicSteps: ruleResult.appliedLogicRules,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        if (response.status === 401 || errorData.error === 'MISSING_API_KEY') {
          throw new Error('MISSING_API_KEY:' + (errorData.message || 'Gemini API Key required.'));
        }
        throw new Error(errorData.error || 'Failed to convert .docx via AI');
      }

      const data = await response.json();
      if (data.success && data.educatorTxt) {
        onStatusUpdate?.('Conversion completed successfully!');
        
        // Combine client-side logic steps with server audit steps
        const combinedLogicSteps = Array.from(
          new Set([...ruleResult.appliedLogicRules, ...(data.audit?.logicSteps || [])])
        );
        const aiSteps = data.audit?.aiSteps || ruleResult.remainingAiTasks;
        
        const totalCount = combinedLogicSteps.length + aiSteps.length;
        const calcLogicPct = totalCount > 0 ? Math.round((combinedLogicSteps.length / totalCount) * 100) : 50;

        return {
          text: data.educatorTxt,
          audit: {
            logicSteps: combinedLogicSteps,
            aiSteps,
            logicPercentage: data.audit?.logicPercentage || calcLogicPct,
            aiPercentage: data.audit?.aiPercentage || (100 - calcLogicPct),
            qaFlags: data.audit?.qaFlags || ['QA Rules Validation Passed']
          },
          diagnostic: {
            timestamp: new Date().toISOString(),
            filename: file.name,
            fileSizeBytes: file.size,
            rawTextLength: rawText.length,
            rawHtmlLength: rawHtml.length,
            rawTextSnippet: rawText.slice(0, 3000),
            rawHtmlSnippet: rawHtml.slice(0, 3000),
            clientRulesApplied: ruleResult.appliedLogicRules,
            convertedMathCardsCount: (ruleResult.transformedText.match(/class="math-card"/g) || []).length,
            preprocessedSnippet: ruleResult.transformedText.slice(0, 3000),
            serverResponseEducatorTxt: data.educatorTxt,
            serverAudit: data.audit,
          }
        };
      } else {
        throw new Error('Invalid response from conversion API');
      }
    } catch (err: any) {
      console.warn('Docx AI conversion error, falling back to deterministic Educator format builder:', err);
      onStatusUpdate?.('Fallback to deterministic Educator code generator');

      const fallbackTxt = buildFallbackEducatorTxt(ruleResult.transformedText);
      const mathCardsCount = (fallbackTxt.match(/class="math-card"/g) || []).length;

      return {
        text: fallbackTxt,
        audit: {
          logicSteps: [...ruleResult.appliedLogicRules, 'Converted manuscript into flat Educator code via deterministic fallback engine'],
          aiSteps: ['AI processing fallback — used deterministic logic engine'],
          logicPercentage: 100,
          aiPercentage: 0,
          qaFlags: ['Fallback Mode Activated', 'MathJax Cards Embedded']
        },
        diagnostic: {
          timestamp: new Date().toISOString(),
          filename: file.name,
          fileSizeBytes: file.size,
          rawTextLength: rawText.length,
          rawHtmlLength: rawHtml.length,
          rawTextSnippet: rawText.slice(0, 3000),
          rawHtmlSnippet: rawHtml.slice(0, 3000),
          clientRulesApplied: ruleResult.appliedLogicRules,
          convertedMathCardsCount: mathCardsCount,
          preprocessedSnippet: ruleResult.transformedText.slice(0, 3000),
          serverResponseEducatorTxt: fallbackTxt,
          serverAudit: null,
          error: err.message || String(err)
        }
      };
    }
  }

  // Standard text/json files
  onStatusUpdate?.('Loading text file...');
  const text = await file.text();
  return {
    text,
    audit: {
      logicSteps: ['Direct file text reader', 'Plaintext parsing'],
      aiSteps: [],
      logicPercentage: 100,
      aiPercentage: 0,
      qaFlags: ['Direct text file loaded']
    }
  };
}

