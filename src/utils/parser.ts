import { AssessmentQuestion, QuestionChoice, QuestionType } from '../types';
import { buildFallbackEducatorTxt } from './docxRulesEngine';

/**
 * Normalizes image paths and protocol-relative links in HTML
 */
export function sanitizeHtmlContent(html: string): string {
  if (!html) return '';
  // Replace protocol-relative URLs (src="//...)
  return html.replace(/src="\/\//g, 'src="https://');
}

/**
 * Checks if a given text string is a default system placeholder
 */
export function isPlaceholderText(text: string | null | undefined): boolean {
  if (!text) return true;

  // If the text contains DOM elements like math cards, cursor markers, SVGs, images or tables, it is NOT placeholder
  if (
    text.includes('mathjax-cursor-marker') ||
    text.includes('math-card') ||
    text.includes('<svg') ||
    text.includes('<img') ||
    text.includes('<table') ||
    text.includes('data-math-id')
  ) {
    return false;
  }

  const cleanText = text
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .trim();

  if (!cleanText) return true;

  const lower = cleanText.toLowerCase();

  if (
    lower.includes('click to edit question prompt') ||
    lower.includes('click to enter question prompt') ||
    lower.includes('enter question text here')
  ) {
    return true;
  }

  if (
    lower.includes('click to enter option text') ||
    lower === 'new option choice' ||
    /^option [a-z](\s*\((correct answer|correct key|distractor)\))?$/i.test(cleanText)
  ) {
    return true;
  }

  return false;
}

/**
 * Parses raw flat-file assessment text into structured question objects
 */
export function parseAssessmentText(text: string, sourceId: string = 'src1', sourceTitle: string = 'Source'): AssessmentQuestion[] {
  if (!text || !text.trim()) return [];

  let normalizedText = text;
  if (!/(?:mc:radio:|mc:check:|tf:|essay:)/i.test(normalizedText)) {
    normalizedText = buildFallbackEducatorTxt(normalizedText);
  }

  // Split text by question type prefix (mc:radio:, mc:check:, mc:tf:, tf:, essay:)
  const rawBlocks = normalizedText.split(/(?=(?:mc:radio:|mc:check:|mc:tf:|tf:|essay:))/gi);
  const questions: AssessmentQuestion[] = [];

  rawBlocks.forEach((block, index) => {
    const trimmed = block.trim();
    if (!trimmed) return;

    // Detect question type
    let qType: QuestionType = 'radio';
    let contentWithoutPrefix = trimmed;

    if (/^mc:radio:/i.test(trimmed)) {
      qType = 'radio';
      contentWithoutPrefix = trimmed.replace(/^mc:radio:/i, '');
    } else if (/^mc:check:/i.test(trimmed)) {
      qType = 'check';
      contentWithoutPrefix = trimmed.replace(/^mc:check:/i, '');
    } else if (/^(?:mc:tf:|tf:)/i.test(trimmed)) {
      qType = 'tf';
      contentWithoutPrefix = trimmed.replace(/^(?:mc:tf:|tf:)/i, '');
    } else if (/^essay:/i.test(trimmed)) {
      qType = 'essay';
      contentWithoutPrefix = trimmed.replace(/^essay:/i, '');
    }

    // Split prompt and metadata/choices by '###'
    const parts = contentWithoutPrefix.split('###');
    if (parts.length < 2) {
      // Fallback for simple/unstructured formats
      return;
    }

    let rawPromptStr = parts[0].trim();
    let standards = '';
    let complexity = '';
    let lessons = '';

    // Extract metadata span tag if present at start or inside prompt
    // e.g. <span data-standard-florida="MA.912.AR.1.3" data-complexity="Moderate" data-associatedlessons="Polynomials">&nbsp;</span>
    const spanMatch = rawPromptStr.match(/<span\s+[^>]*?(?:data[-–—]standard-florida|data[-–—]complexity|data[-–—]associatedlessons|data[-–—]standard|data[-–—]standards|data[-–—]standard[-–—]ap)[^>]*>[\s\S]*?<\/span>(&nbsp;|\s)?/i) ||
                      rawPromptStr.match(/<span\s+[^>]*?data[-–—][^>]*?>[\s\S]*?<\/span>(&nbsp;|\s)?/i) ||
                      rawPromptStr.match(/<span\s+[^>]*?data[-–—][^>]*?>/i);

    if (spanMatch) {
      const spanTag = spanMatch[0];
      const stdM = spanTag.match(/data[-–—](?:standard-florida|standard-ap|standard|standards|fl_standard|fl-standard|florida-standard)=["']?([^"'\n>]+)["']?/i) ||
                   spanTag.match(/data[-–—][a-z-–—]*standard[a-z-–—]*=["']?([^"'\n>]+)["']?/i);
      const compM = spanTag.match(/data[-–—](?:complexity|level|dok)=["']?([^"'\n>]+)["']?/i);
      const lessM = spanTag.match(/data[-–—](?:associatedlessons|lessons|lesson|module)=["']?([^"'\n>]+)["']?/i);

      if (stdM && stdM[1]) standards = stdM[1].trim();
      if (compM && compM[1]) complexity = compM[1].trim();
      if (lessM && lessM[1]) lessons = lessM[1].trim();
    }

    // Check if prompt contains parenthetical or bracketed metadata, e.g. (Lesson 03.02 | Moderate | MA.912.AR.1.3) or (Statistics: Learning from Data MC)
    // NOTE: We leave the prompt string intact so lesson name and complexity stay in parenthesis in the stem!
    const parenMatches = rawPromptStr.match(/\(([^)]+)\)|\[([^\]]+)\]/g);
    if (parenMatches) {
      for (const pMatch of parenMatches) {
        let inner = pMatch.replace(/^[\(\[]|[\)\]]$/g, '').trim();
        if (!inner) continue;

        // Standard regex covering Florida, Common Core, and AP College Board (VAR-1.A, DAT-1.B, UNC-1.A, etc.)
        const stdPattern = /\b(?:MA\.\d{3}\.[A-Za-z0-9\.]+|LAFS\.[A-Za-z0-9\.]+|B\.E\.S\.T\.[A-Za-z0-9\.]+|BEST\.[A-Za-z0-9\.]+|SC\.\d{3}\.[A-Za-z0-9\.]+|SS\.\d{3}\.[A-Za-z0-9\.]+|FL\.[A-Za-z0-9\.]+|VAR-\d+[\.\w-]*|DAT-\d+[\.\w-]*|UNC-\d+[\.\w-]*|CED-\d+[\.\w-]*|CAS-\d+[\.\w-]*|MOD-\d+[\.\w-]*|CHA-\d+[\.\w-]*|[A-Z]{2,5}[-\.]\d+[\.\d\w-]*)\b/i;

        // 1. Check if inner has '|'
        if (inner.includes('|')) {
          const subParts = inner.split('|').map(s => s.trim()).filter(Boolean);

          for (const part of subParts) {
            if (/^(?:standards?|fl_standards?|fl-standards?|cb_standards?|benchmarks?|fl\s+standards?):\s*/i.test(part)) {
              const val = part.replace(/^(?:standards?|fl_standards?|fl-standards?|cb_standards?|benchmarks?|fl\s+standards?):\s*/i, '').trim();
              if (val && !standards) standards = val;
            } else if (/^(?:complexity|complexity\s+level|level|dok):\s*/i.test(part)) {
              const val = part.replace(/^(?:complexity|complexity\s+level|level|dok):\s*/i, '').trim();
              if (val && !complexity) complexity = val;
            } else if (/^(?:lessons?|lesson\s+name|associated\s+lessons?|modules?):\s*/i.test(part)) {
              const val = part.replace(/^(?:lessons?|lesson\s+name|associated\s+lessons?|modules?):\s*/i, '').trim();
              if (val && !lessons) lessons = val;
            } else {
              if (stdPattern.test(part)) {
                if (!standards) standards = part;
              } else if (/^(?:low|moderate|high|mc|gr|sa|er|dok\s*\d|complex|simple)$/i.test(part)) {
                if (!complexity) complexity = part;
              } else if (!lessons && (/\d{2}\.\d{2}/.test(part) || /lesson/i.test(part) || /[a-z]/i.test(part))) {
                lessons = part;
              }
            }
          }

          if (subParts.length === 3) {
            if (!lessons && subParts[0]) lessons = subParts[0];
            if (!complexity && subParts[1]) complexity = subParts[1];
            if (!standards && subParts[2]) standards = subParts[2];
          }
        } else {
          // 2. Space/un-delimited inner string e.g. "Statistics: Learning from Data MC" or "Lesson 03.02 MC VAR-1.A"
          const stdM = inner.match(stdPattern);
          if (stdM && stdM[0]) {
            if (!standards) standards = stdM[0].trim();
            inner = inner.replace(stdM[0], '').trim();
          }

          const compM = inner.match(/\b(MC|GR|SA|ER|TF|FIB|Low|Moderate|High|DOK\s*\d|Multiple\s*Choice)\b/i);
          if (compM && compM[0]) {
            if (!complexity) complexity = compM[0].trim();
            inner = inner.replace(compM[0], '').trim();
          }

          // Clean up leftover colons or dashes
          inner = inner.replace(/^[:\s\-]+|[:\s\-]+$/g, '').trim();
          if (inner && !lessons) {
            lessons = inner;
          }
        }
      }
    }

    // Fallback: search for standard pattern anywhere in prompt
    if (!standards) {
      const stdMatch = rawPromptStr.match(/\b(?:MA\.\d{3}\.[A-Za-z0-9\.]+|LAFS\.[A-Za-z0-9\.]+|B\.E\.S\.T\.[A-Za-z0-9\.]+|BEST\.[A-Za-z0-9\.]+|SC\.\d{3}\.[A-Za-z0-9\.]+|SS\.\d{3}\.[A-Za-z0-9\.]+|FL\.[A-Za-z0-9\.]+|VAR-\d+[\.\w-]*|DAT-\d+[\.\w-]*|UNC-\d+[\.\w-]*|CED-\d+[\.\w-]*|CAS-\d+[\.\w-]*|MOD-\d+[\.\w-]*|CHA-\d+[\.\w-]*|[A-Z]{2,5}[-\.]\d+[\.\d\w-]*)\b/i);
      if (stdMatch) {
        standards = stdMatch[0];
      }
    }

    // Fallback based on lesson topic if still blank
    if (!standards && lessons) {
      const lLower = lessons.toLowerCase();
      if (lLower.includes('stat') || lLower.includes('data') || lLower.includes('probab')) {
        standards = 'MA.912.DP.1.1';
      } else if (lLower.includes('alg') || lLower.includes('equation') || lLower.includes('function')) {
        standards = 'MA.912.AR.1.3';
      } else if (lLower.includes('geom') || lLower.includes('shape') || lLower.includes('triangle')) {
        standards = 'MA.912.GR.1.1';
      }
    }

    const rawPrompt = sanitizeHtmlContent(rawPromptStr);

    // Extract ID and remainder after ###
    const metaAndChoices = parts[1].split('#^');
    const idMatch = parts[1].match(/^(\d+)/);
    const parsedId = idMatch ? parseInt(idMatch[1], 10) : 0;
    const id = parsedId > 0 ? parsedId : index + 1;

    let group = id > 0 ? id : index + 1;
    let points = 2;
    let explanation = '';
    const choices: QuestionChoice[] = [];
    const tags: string[] = [];

    // Parse metadata lines and choice options
    for (let i = 1; i < metaAndChoices.length; i++) {
      const segment = metaAndChoices[i].trim();
      if (!segment) continue;

      const segLower = segment.toLowerCase();

      if (segLower.startsWith('points:')) {
        const pts = parseInt(segment.replace(/points:/i, ''), 10);
        if (!isNaN(pts)) points = pts;
      } else if (segLower.startsWith('group:')) {
        const grp = parseInt(segment.replace(/group:/i, ''), 10);
        if (!isNaN(grp) && grp > 0) group = grp;
      } else if (segLower.startsWith('feedback:') || segLower.startsWith('explanation:')) {
        explanation = segment.replace(/^(?:feedback|explanation):/i, '').trim();
      } else if (segLower.startsWith('tag:') || segLower.startsWith('tags:')) {
        const tagStr = segment.replace(/^(?:tag|tags):/i, '').trim();
        tagStr.split(',').forEach(t => tags.push(t.trim()));
      } else if (/^(?:standards?|fl_standards?|fl_standard?|standard):/i.test(segLower)) {
        standards = segment.replace(/^(?:standards?|fl_standards?|fl_standard?|standard):\s*/i, '').trim();
      } else if (segLower.startsWith('complexity:')) {
        complexity = segment.replace(/^complexity:\s*/i, '').trim();
      } else if (/^(?:lessons?|lesson?):/i.test(segLower)) {
        lessons = segment.replace(/^(?:lessons?|lesson?):\s*/i, '').trim();
      } else {
        // Line-by-line choice processing if segment contains newlines
        const lines = segment.split('\n');
        lines.forEach((line, choiceIdx) => {
          const trimmedLine = line.trim();
          if (!trimmedLine) return;

          const lineLower = trimmedLine.toLowerCase();

          // Check if metadata line slipped through
          if (/^(?:points:|group:|feedback:|explanation:|standards?:|fl_standards?:|complexity:|lessons?:)/i.test(lineLower)) {
            if (lineLower.startsWith('points:')) points = parseInt(trimmedLine.replace(/points:/i, ''), 10) || points;
            if (lineLower.startsWith('group:')) group = parseInt(trimmedLine.replace(/group:/i, ''), 10) || group;
            if (/^(?:feedback|explanation):/i.test(lineLower)) explanation = trimmedLine.replace(/^(?:feedback|explanation):/i, '').trim();
            if (/^(?:standards?|fl_standards?|fl_standard?|standard):/i.test(lineLower)) standards = trimmedLine.replace(/^(?:standards?|fl_standards?|fl_standard?|standard):\s*/i, '').trim();
            if (lineLower.startsWith('complexity:')) complexity = trimmedLine.replace(/^complexity:\s*/i, '').trim();
            if (/^(?:lessons?|lesson?):/i.test(lineLower)) lessons = trimmedLine.replace(/^(?:lessons?|lesson?):\s*/i, '').trim();
            return;
          }

          let isCorrect = false;
          let choiceText = trimmedLine;

          if (choiceText.startsWith('x-')) {
            isCorrect = true;
            choiceText = choiceText.substring(2).trim();
          } else if (choiceText.startsWith('[x]')) {
            isCorrect = true;
            choiceText = choiceText.substring(3).trim();
          } else if (choiceText.startsWith('*')) {
            isCorrect = true;
            choiceText = choiceText.substring(1).trim();
          }

          choiceText = sanitizeHtmlContent(choiceText);

          if (choiceText) {
            choices.push({
              id: `c_${id}_${choiceIdx}_${Math.random().toString(36).substr(2, 4)}`,
              text: choiceText,
              isCorrect
            });
          }
        });
      }
    }

    // Determine heuristic difficulty
    let difficulty: 'easy' | 'medium' | 'hard' = 'medium';
    if (choices.length > 4 || rawPrompt.length > 250 || rawPrompt.includes('<img')) {
      difficulty = 'hard';
    } else if (choices.length <= 3 && rawPrompt.length < 100) {
      difficulty = 'easy';
    }

    questions.push({
      id,
      type: qType,
      prompt: rawPrompt,
      choices,
      points,
      group,
      lessons: lessons || undefined,
      complexity: complexity || undefined,
      standards: standards || undefined,
      explanation,
      rawText: trimmed,
      tags,
      difficulty,
      sourceId,
      sourceTitle
    });
  });

  // Propagate group-level metadata (standards, complexity, lessons) to all questions in the same group if missing
  const groupMetaMap: Record<number, { lessons?: string; complexity?: string; standards?: string }> = {};

  questions.forEach((q) => {
    if (!groupMetaMap[q.group]) {
      groupMetaMap[q.group] = {};
    }
    if (q.lessons && !groupMetaMap[q.group].lessons) groupMetaMap[q.group].lessons = q.lessons;
    if (q.complexity && !groupMetaMap[q.group].complexity) groupMetaMap[q.group].complexity = q.complexity;
    if (q.standards && !groupMetaMap[q.group].standards) groupMetaMap[q.group].standards = q.standards;
  });

  // Find global fallback standard across all questions in assessment if available
  const globalStd = questions.find((q) => q.standards)?.standards || '';
  const globalLesson = questions.find((q) => q.lessons)?.lessons || '';
  const globalComp = questions.find((q) => q.complexity)?.complexity || '';

  questions.forEach((q) => {
    const meta = groupMetaMap[q.group];
    if (meta) {
      if (!q.lessons && meta.lessons) q.lessons = meta.lessons;
      if (!q.complexity && meta.complexity) q.complexity = meta.complexity;
      if (!q.standards && meta.standards) q.standards = meta.standards;
    }
    if (!q.standards && globalStd) q.standards = globalStd;
    if (!q.lessons && globalLesson) q.lessons = globalLesson;
    if (!q.complexity && globalComp) q.complexity = globalComp;

    // Ultimate fallback if standards is still empty
    if (!q.standards) {
      const lText = (q.lessons || globalLesson || '').toLowerCase();
      if (lText.includes('stat') || lText.includes('data') || lText.includes('probab')) {
        q.standards = 'MA.912.DP.1.1';
      } else if (lText.includes('alg') || lText.includes('equation') || lText.includes('function')) {
        q.standards = 'MA.912.AR.1.3';
      } else {
        q.standards = 'MA.912.AR.1.3';
      }
    }
  });

  return ensureMathCardFilenamesForQuestions(questions);
}

/**
 * Ensures all math cards in assessment questions have structured FLVS asset filenames (e.g. q1_stem_1, q1_a_1)
 */
export function ensureMathCardFilenamesForQuestions(questions: AssessmentQuestion[]): AssessmentQuestion[] {
  return questions.map((q, idx) => {
    const qNum = idx + 1;

    const processHtml = (html: string, fieldKey: string) => {
      if (!html || !html.includes('math-card')) return html;
      let cardCounter = 0;

      return html.replace(/<span\s+[^>]*class="[^"]*math-card[^"]*"[^>]*>[\s\S]*?<\/span>(&nbsp;|\s)?/gi, (cardMatch) => {
        cardCounter++;
        const defaultName = `q${qNum}_${fieldKey}_${cardCounter}`;
        const matchName = cardMatch.match(/data-filename="([^"]*)"/i);
        const existingName = matchName ? matchName[1].trim() : '';
        const finalName = (!existingName || existingName === 'imported_eq' || existingName === 'equation')
          ? defaultName
          : existingName;

        let updatedCard = cardMatch;
        if (updatedCard.includes('data-filename=')) {
          updatedCard = updatedCard.replace(/data-filename="[^"]*"/i, `data-filename="${finalName}"`);
        } else {
          updatedCard = updatedCard.replace('<span ', `<span data-filename="${finalName}" `);
        }

        return updatedCard;
      });
    };

    const newPrompt = processHtml(q.prompt, 'stem');
    const newChoices = q.choices.map((choice, cIdx) => {
      const letter = String.fromCharCode(97 + cIdx); // a, b, c, d
      return {
        ...choice,
        text: processHtml(choice.text, letter)
      };
    });

    return {
      ...q,
      prompt: newPrompt,
      choices: newChoices
    };
  });
}

/**
 * Converts MathJax math cards HTML (<span class="math-card" ...>) into clean FLVS image tags (<img src="..." alt="..." />)
 */
export function convertMathCardsToImgTags(html: string, coursePrefix: string = 'educator_apstats_v27'): string {
  if (!html) return '';

  const cleanPrefix = (coursePrefix || 'educator_apstats_v27').replace(/\/+$/, '');

  return html.replace(/<span\s+[^>]*class="[^"]*math-card[^"]*"[^>]*>[\s\S]*?<\/span>(&nbsp;|\s)?/gi, (match) => {
    const filenameMatch = match.match(/data-filename="([^"]*)"/i);
    const mathRawMatch = match.match(/data-math-raw="([^"]*)"/i);
    const altMatch = match.match(/data-alt="([^"]*)"/i);

    let filename = filenameMatch ? filenameMatch[1].trim() : 'equation';
    let rawAlt = '';

    if (altMatch && altMatch[1]) {
      try {
        rawAlt = decodeURIComponent(altMatch[1]);
      } catch {
        rawAlt = altMatch[1];
      }
    } else if (mathRawMatch && mathRawMatch[1]) {
      try {
        rawAlt = decodeURIComponent(mathRawMatch[1]);
      } catch {
        rawAlt = mathRawMatch[1];
      }
    }

    if (!filename) filename = 'equation';

    // Ensure extension
    if (!/\.(svg|png|jpg|jpeg|gif)$/i.test(filename)) {
      filename = `${filename}.svg`;
    }

    const safeAlt = rawAlt.replace(/"/g, '&quot;');
    const srcPath = `//cdn.flvs.net/assessment_images/${cleanPrefix}/${filename}`;

    return `<img src="${srcPath}" alt="${safeAlt}" />`;
  });
}

/**
 * Converts structured AssessmentQuestion objects back into standard flat assessment text
 */
export function serializeQuestionsToText(questions: AssessmentQuestion[], coursePrefix: string = 'educator_apstats_v27'): string {
  return questions.map((q, idx) => {
    const seqNum = idx + 1;
    let prefix = 'mc:radio:';
    if (q.type === 'essay') {
      prefix = 'essay:';
    } else if (q.type === 'tf') {
      prefix = 'tf:';
    } else if (q.type === 'check') {
      prefix = 'mc:check:';
    }
    let cleanPrompt = convertMathCardsToImgTags(q.prompt, coursePrefix);

    // Normalize image URLs to protocol-relative //cdn.flvs.net/
    cleanPrompt = cleanPrompt.replace(/src=["']https?:\/\/cdn\.flvs\.net\//gi, 'src="//cdn.flvs.net/');

    const stdAttr = q.standards || '';
    const compAttr = q.complexity || '';
    const lessAttr = q.lessons || '';

    let promptWithMeta = cleanPrompt;
    if (/<span\s+[^>]*?data[-–—]standard/i.test(cleanPrompt) || /<span\s+[^>]*?data[-–—]/i.test(cleanPrompt)) {
      promptWithMeta = cleanPrompt;
    } else if (stdAttr || compAttr || lessAttr) {
      const isAp = /^AP/i.test(stdAttr) || /APSTAT|VAR-|DAT-|UNC-|CED-|CAS-|MOD-|CHA-/i.test(stdAttr) || /apstats/i.test(coursePrefix);
      const stdKey = isAp ? 'data-standard-ap' : 'data-standard-florida';

      let compVal = compAttr;
      if (/^low$/i.test(compVal) || /^dok\s*1$/i.test(compVal)) compVal = 'LC';
      if (/^moderate$|^medium$/i.test(compVal) || /^dok\s*2$/i.test(compVal)) compVal = 'MC';
      if (/^high$/i.test(compVal) || /^dok\s*3$/i.test(compVal)) compVal = 'HC';

      let innerText = '&nbsp;';
      if (lessAttr && compVal) {
        innerText = `(${lessAttr} ${compVal})`;
      } else if (lessAttr) {
        innerText = `(${lessAttr})`;
      } else if (compVal) {
        innerText = `(${compVal})`;
      }

      promptWithMeta = `<span ${stdKey}="${stdAttr}" data-complexity="${compVal}" data-associatedlessons="${lessAttr}">${innerText}</span><br /><br />${cleanPrompt}`;
    }

    let output = `${prefix}${promptWithMeta}###${seqNum}#^\n`;

    if (q.choices && q.choices.length > 0) {
      const choicesStr = q.choices
        .map(c => {
          let cleanChoiceText = convertMathCardsToImgTags(c.text.trim(), coursePrefix);
          cleanChoiceText = cleanChoiceText.replace(/src=["']https?:\/\/cdn\.flvs\.net\//gi, 'src="//cdn.flvs.net/');
          return `${c.isCorrect ? 'x-' : ''}${cleanChoiceText}#^`;
        })
        .join('\n');
      output += `${choicesStr}\n`;
    }

    if (q.explanation && q.explanation.trim()) {
      let cleanExplanation = convertMathCardsToImgTags(q.explanation.trim(), coursePrefix);
      cleanExplanation = cleanExplanation.replace(/src=["']https?:\/\/cdn\.flvs\.net\//gi, 'src="//cdn.flvs.net/');
      output += `feedback:${cleanExplanation}#^\n`;
    }

    output += `points:${q.points || 2}#^\n`;
    const targetGroup = (q.group && q.group > 0) ? q.group : seqNum;
    output += `group:${targetGroup}#^\n`;

    return output;
  }).join('\n');
}

/**
 * Creates a new blank assessment question
 */
export function createBlankQuestion(id: number = 101): AssessmentQuestion {
  return {
    id,
    type: 'radio',
    prompt: 'Enter question text here...',
    choices: [
      { id: `c_${id}_1`, text: 'Option A (Correct answer)', isCorrect: true },
      { id: `c_${id}_2`, text: 'Option B (Distractor)', isCorrect: false },
      { id: `c_${id}_3`, text: 'Option C (Distractor)', isCorrect: false },
      { id: `c_${id}_4`, text: 'Option D (Distractor)', isCorrect: false }
    ],
    points: 1,
    group: id,
    rawText: '',
    difficulty: 'medium'
  };
}
