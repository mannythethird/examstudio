import React, { useState, useRef } from 'react';
import {
  UploadCloud,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  Trash2,
  Eye,
  Sparkles,
  BarChart2,
  RefreshCw,
  FileCode,
  Link2,
} from 'lucide-react';
import { parseAssessmentText, serializeQuestionsToText } from '../utils/parser';
import { processUploadedFile } from '../utils/docxHandler';

interface DiffLine {
  lineNum: number;
  gen: string | undefined;
  ref: string | undefined;
  isMatch: boolean;
}

interface BatchFileResult {
  id: string;
  baseName: string;
  docxFilename?: string;
  txtFilename?: string;
  mode: 'docx_vs_txt' | 'txt_self' | 'docx_unpaired';
  fileSizeBytes: number;
  rawBaseline: string;
  generatedCode: string;
  parsedQuestionCount: number;
  similarity: number;
  matches: number;
  totalLines: number;
  genLineCount: number;
  refLineCount: number;
  diffs: DiffLine[];
  isExpanded: boolean;
  copiedSingleReport: boolean;
}

interface BatchComparePaneProps {
  repoFolder?: string;
}

export const BatchComparePane: React.FC<BatchComparePaneProps> = ({
  repoFolder = 'educator_apstats_v27',
}) => {
  const [batchResults, setBatchResults] = useState<BatchFileResult[]>([]);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [copiedConsolidated, setCopiedConsolidated] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Helper to normalize base filename
  const getBaseName = (filename: string): string => {
    let name = filename.replace(/\.(docx|doc|txt)$/i, '').trim().toLowerCase();
    // Normalize part variations e.g. "0108pt2", "0108part2", "0108_pt2" -> "0108p2" while keeping "0108" distinct
    name = name.replace(/(\d+)(?:_|-)?(?:part|pt|p)(\d+)/gi, '$1p$2');
    return name;
  };

  // Helper to compare two code strings line by line
  const computeDiff = (generated: string, baseline: string) => {
    const cleanGen = generated ? generated.trimEnd() : '';
    const cleanRef = baseline ? baseline.trimEnd() : '';

    const genLines = cleanGen ? cleanGen.split('\n') : [];
    const refLines = cleanRef ? cleanRef.split('\n') : [];
    const maxLines = Math.max(genLines.length, refLines.length);

    let matches = 0;
    const diffs: DiffLine[] = [];

    const normalizeLine = (str: string | undefined) => {
      if (str === undefined) return undefined;
      let s = str.trim();

      // Normalize entity quotes and quotes/dashes
      s = s
        .replace(/\\"/g, '"')
        .replace(/\\'/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&ldquo;|&rdquo;|“|”/g, '"')
        .replace(/&lsquo;|&rsquo;|‘|’/g, "'");

      // Strip trailing <br> before choice delimiter #^
      s = s.replace(/<br\s*\/?>\s*#\^/gi, '#^');

      // Strip trailing <br /><br /> or <br> immediately before question delimiter ###[N]#^
      s = s.replace(/(?:<br\s*\/?>\s*)+###(\d+)#\^/gi, '###$1#^');

      // Normalize spacing around inline formatting tags like <em>...</em>
      s = s.replace(/\s*<em\b[^>]*>\s*/gi, ' <em>')
           .replace(/\s*<\/em>\s*/gi, '</em> ')
           .replace(/\s+/g, ' ');

      // Normalize delimiter spacing
      s = s.replace(/\s+#\^/g, '#^').replace(/\s+###(\d+)#\^/g, '###$1#^');

      return s.trim();
    };

    for (let i = 0; i < maxLines; i++) {
      const genVal = genLines[i];
      const refVal = refLines[i];
      const normGen = normalizeLine(genVal);
      const normRef = normalizeLine(refVal);
      const isMatch = normGen !== undefined && normRef !== undefined && normGen === normRef;

      if (isMatch) matches++;

      diffs.push({
        lineNum: i + 1,
        gen: genVal,
        ref: refVal,
        isMatch,
      });
    }

    const similarity = maxLines > 0 ? Math.round((matches / maxLines) * 100) : 100;

    return {
      similarity,
      matches,
      totalLines: maxLines,
      genLineCount: genLines.length,
      refLineCount: refLines.length,
      diffs,
    };
  };

  const processFiles = async (files: FileList | File[]) => {
    if (!files || files.length === 0) return;

    const fileList: File[] = Array.from(files as FileList);
    setIsProcessing(true);

    // Group files by base name
    const fileGroups = new Map<
      string,
      { docxFile?: File; txtFile?: File; baseName: string }
    >();

    for (const f of fileList) {
      const base = getBaseName(f.name);
      if (!fileGroups.has(base)) {
        fileGroups.set(base, { baseName: base });
      }
      const grp = fileGroups.get(base)!;
      const lower = f.name.toLowerCase();
      if (lower.endsWith('.docx') || lower.endsWith('.doc')) {
        grp.docxFile = f;
      } else if (lower.endsWith('.txt')) {
        grp.txtFile = f;
      }
    }

    const groups = Array.from(fileGroups.values());
    const newResults: BatchFileResult[] = [];

    for (let i = 0; i < groups.length; i++) {
      const grp = groups[i];
      setStatusMessage(
        `Processing group ${i + 1} of ${groups.length}: ${grp.baseName}...`
      );

      try {
        if (grp.docxFile && grp.txtFile) {
          // MODE 1: DOCX converted vs TXT Benchmark
          const docxRes = await processUploadedFile(grp.docxFile, (s) =>
            setStatusMessage(`[${grp.baseName}] ${s}`)
          );
          const rawDocxConverted = docxRes.text || '';

          // Normalize converted DOCX code through parser
          const parsedDocxQuestions = parseAssessmentText(rawDocxConverted);
          const generatedCode = serializeQuestionsToText(
            parsedDocxQuestions,
            repoFolder
          );

          // Read TXT benchmark file as manual reference
          const rawBaseline = await grp.txtFile.text();
          const diffStats = computeDiff(generatedCode, rawBaseline);

          newResults.push({
            id: `batch_${Date.now()}_${i}_${Math.random().toString(36).substr(2, 5)}`,
            baseName: grp.baseName,
            docxFilename: grp.docxFile.name,
            txtFilename: grp.txtFile.name,
            mode: 'docx_vs_txt',
            fileSizeBytes: grp.docxFile.size + grp.txtFile.size,
            rawBaseline,
            generatedCode,
            parsedQuestionCount: parsedDocxQuestions.length,
            similarity: diffStats.similarity,
            matches: diffStats.matches,
            totalLines: diffStats.totalLines,
            genLineCount: diffStats.genLineCount,
            refLineCount: diffStats.refLineCount,
            diffs: diffStats.diffs,
            isExpanded: false,
            copiedSingleReport: false,
          });
        } else if (grp.txtFile && !grp.docxFile) {
          // MODE 2: Single TXT file (Legacy / TXT Self-Regression)
          const rawBaseline = await grp.txtFile.text();
          const parsedQuestions = parseAssessmentText(rawBaseline);
          const generatedCode = serializeQuestionsToText(
            parsedQuestions,
            repoFolder
          );

          const diffStats = computeDiff(generatedCode, rawBaseline);

          newResults.push({
            id: `batch_${Date.now()}_${i}_${Math.random().toString(36).substr(2, 5)}`,
            baseName: grp.baseName,
            txtFilename: grp.txtFile.name,
            mode: 'txt_self',
            fileSizeBytes: grp.txtFile.size,
            rawBaseline,
            generatedCode,
            parsedQuestionCount: parsedQuestions.length,
            similarity: diffStats.similarity,
            matches: diffStats.matches,
            totalLines: diffStats.totalLines,
            genLineCount: diffStats.genLineCount,
            refLineCount: diffStats.refLineCount,
            diffs: diffStats.diffs,
            isExpanded: false,
            copiedSingleReport: false,
          });
        } else if (grp.docxFile && !grp.txtFile) {
          // MODE 3: DOCX uploaded without matching TXT benchmark
          const docxRes = await processUploadedFile(grp.docxFile, (s) =>
            setStatusMessage(`[${grp.baseName}] ${s}`)
          );
          const rawDocxConverted = docxRes.text || '';
          const parsedDocxQuestions = parseAssessmentText(rawDocxConverted);
          const generatedCode = serializeQuestionsToText(
            parsedDocxQuestions,
            repoFolder
          );

          const placeholderRef = `[MISSING BENCHMARK FILE]\nTo complete benchmark comparison for ${grp.docxFile.name}, upload ${grp.baseName}.txt alongside this file.`;
          const diffStats = computeDiff(generatedCode, placeholderRef);

          newResults.push({
            id: `batch_${Date.now()}_${i}_${Math.random().toString(36).substr(2, 5)}`,
            baseName: grp.baseName,
            docxFilename: grp.docxFile.name,
            mode: 'docx_unpaired',
            fileSizeBytes: grp.docxFile.size,
            rawBaseline: placeholderRef,
            generatedCode,
            parsedQuestionCount: parsedDocxQuestions.length,
            similarity: 0,
            matches: 0,
            totalLines: diffStats.totalLines,
            genLineCount: diffStats.genLineCount,
            refLineCount: diffStats.refLineCount,
            diffs: diffStats.diffs,
            isExpanded: true,
            copiedSingleReport: false,
          });
        }
      } catch (err) {
        console.error(`Error processing batch group ${grp.baseName}:`, err);
      }
    }

    setBatchResults((prev) => [...prev, ...newResults]);
    setIsProcessing(false);
    setStatusMessage('');
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const fileList: File[] = Array.from(e.target.files);
      e.target.value = '';
      processFiles(fileList);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const fileList: File[] = Array.from(e.dataTransfer.files);
      processFiles(fileList);
    }
  };

  const toggleExpand = (id: string) => {
    setBatchResults((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, isExpanded: !item.isExpanded } : item
      )
    );
  };

  const getItemDisplayName = (item: BatchFileResult) => {
    if (item.mode === 'docx_vs_txt') {
      return `${item.docxFilename} ➔ ${item.txtFilename}`;
    }
    return item.docxFilename || item.txtFilename || item.baseName;
  };

  const handleCopySingleReport = (item: BatchFileResult) => {
    const reportText = [
      `Please analyze this side-by-side comparison between the auto-generated assessment code and my hand-written benchmark code for file: ${getItemDisplayName(item)}. Identify the root causes of all discrepancies (e.g., tag formatting, HTML structure, metadata placement, option syntax) and update the generator/parser logic so future outputs match my benchmark code.`,
      ``,
      `=== CODE GENERATOR COMPARISON REPORT [${getItemDisplayName(item)}] ===`,
      `Timestamp: ${new Date().toISOString()}`,
      `Match Rate: ${item.similarity}% (${item.matches} / ${item.totalLines} lines matching)`,
      `Generated Output: ${item.genLineCount} lines`,
      `Manual Reference: ${item.refLineCount} lines`,
      ``,
      `--- DIFFERENCES SUMMARY ---`,
      ...item.diffs
        .filter((d) => !d.isMatch)
        .map(
          (d) =>
            `Line ${d.lineNum}:\n  [GENERATED]: ${d.gen ?? '<MISSING>'}\n  [BENCHMARK]: ${d.ref ?? '<MISSING>'}`
        ),
      ``,
      `--- FULL MANUAL BENCHMARK CODE ---`,
      item.rawBaseline,
      ``,
      `--- FULL GENERATED OUTPUT CODE ---`,
      item.generatedCode,
    ].join('\n');

    navigator.clipboard.writeText(reportText);

    setBatchResults((prev) =>
      prev.map((r) => (r.id === item.id ? { ...r, copiedSingleReport: true } : r))
    );

    setTimeout(() => {
      setBatchResults((prev) =>
        prev.map((r) => (r.id === item.id ? { ...r, copiedSingleReport: false } : r))
      );
    }, 2500);
  };

  const handleCopyConsolidatedReport = () => {
    if (batchResults.length === 0) return;

    const validResults = batchResults.filter((r) => r.mode !== 'docx_unpaired');
    const overallAvgMatch =
      validResults.length > 0
        ? Math.round(
            validResults.reduce((acc, curr) => acc + curr.similarity, 0) /
              validResults.length
          )
        : 0;

    const reportHeader = [
      `Please analyze these batch side-by-side comparisons across ${batchResults.length} benchmark test file(s) (Overall Average Match Rate: ${overallAvgMatch}%). Identify the root causes of all discrepancies (e.g., tag formatting, HTML structure, metadata placement, option syntax, spacing) and update the generator/parser logic so future outputs match my benchmark code 100%.`,
      ``,
      `=======================================================`,
      `=== CONSOLIDATED BATCH CODE GENERATOR COMPARISON REPORT ===`,
      `=======================================================`,
      `Timestamp: ${new Date().toISOString()}`,
      `Total Test Files Analyzed: ${batchResults.length}`,
      `Overall Average Match Rate: ${overallAvgMatch}%`,
      ``,
    ].join('\n');

    const individualReports = batchResults.map((item, idx) => {
      const diffList = item.diffs.filter((d) => !d.isMatch);
      return [
        `-------------------------------------------------------`,
        `FILE #${idx + 1}: ${getItemDisplayName(item)}`,
        `Mode: ${item.mode === 'docx_vs_txt' ? 'DOCX Manuscript ➔ TXT Benchmark' : item.mode === 'txt_self' ? 'TXT Pipeline Self-Regression' : 'Unpaired DOCX'}`,
        `Match Rate: ${item.similarity}% (${item.matches} / ${item.totalLines} lines matching)`,
        `Parsed Questions: ${item.parsedQuestionCount}`,
        `-------------------------------------------------------`,
        diffList.length === 0
          ? `[PERFECT MATCH - 100% Identical Output]`
          : `--- DIFFERENCES SUMMARY (${diffList.length} line mismatch(es)) ---`,
        ...diffList.map(
          (d) =>
            `Line ${d.lineNum}:\n  [GENERATED]: ${d.gen ?? '<MISSING>'}\n  [BENCHMARK]: ${d.ref ?? '<MISSING>'}`
        ),
        ``,
        `--- FULL MANUAL BENCHMARK CODE ---`,
        item.rawBaseline,
        ``,
        `--- FULL GENERATED OUTPUT CODE ---`,
        item.generatedCode,
        ``,
      ].join('\n');
    });

    const fullPayload = reportHeader + individualReports.join('\n\n');
    navigator.clipboard.writeText(fullPayload);

    setCopiedConsolidated(true);
    setTimeout(() => setCopiedConsolidated(false), 3000);
  };

  // Overall statistics
  const totalFiles = batchResults.length;
  const pairedDocxCount = batchResults.filter((r) => r.mode === 'docx_vs_txt').length;
  const txtSelfCount = batchResults.filter((r) => r.mode === 'txt_self').length;
  const unpairedCount = batchResults.filter((r) => r.mode === 'docx_unpaired').length;

  const validResults = batchResults.filter((r) => r.mode !== 'docx_unpaired');
  const overallAvgMatch =
    validResults.length > 0
      ? Math.round(
          validResults.reduce((acc, curr) => acc + curr.similarity, 0) /
            validResults.length
        )
      : 0;
  const perfectMatchCount = validResults.filter((r) => r.similarity === 100).length;
  const mismatchedCount = validResults.length - perfectMatchCount;

  return (
    <div id="batch-compare-container" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Tab Title Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-2xl p-6 sm:p-8 text-white shadow-xl mb-8 border border-slate-800">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center space-x-2 px-3 py-1 bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 rounded-full text-xs font-bold mb-3">
              <BarChart2 className="w-3.5 h-3.5 text-indigo-400" />
              <span>Batch Benchmark Suite</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
              Multi-File Code Regression &amp; Comparison Engine
            </h2>
            <p className="mt-2 text-sm text-slate-300 max-w-3xl leading-relaxed">
              Upload matching pairs of manuscript <code className="text-amber-300 bg-slate-800 px-1.5 py-0.5 rounded text-xs font-mono">.docx</code> files alongside their perfected <code className="text-amber-300 bg-slate-800 px-1.5 py-0.5 rounded text-xs font-mono">.txt</code> benchmark code (e.g. <code className="text-emerald-300 bg-slate-800 px-1.5 py-0.5 rounded text-xs font-mono">0101.docx</code> and <code className="text-emerald-300 bg-slate-800 px-1.5 py-0.5 rounded text-xs font-mono">0101.txt</code>). Files with matching base names are automatically paired!
            </p>
          </div>

          {totalFiles > 0 && (
            <button
              onClick={handleCopyConsolidatedReport}
              className={`shrink-0 inline-flex items-center space-x-2 px-5 py-3 rounded-xl font-bold text-sm shadow-lg transition transform active:scale-95 ${
                copiedConsolidated
                  ? 'bg-emerald-600 text-white shadow-emerald-900/30 ring-2 ring-emerald-400'
                  : 'bg-gradient-to-r from-indigo-500 to-purple-600 hover:from-indigo-600 hover:to-purple-700 text-white shadow-indigo-950/50'
              }`}
            >
              {copiedConsolidated ? (
                <>
                  <Check className="w-5 h-5 text-emerald-200 animate-bounce" />
                  <span>Copied All Reports to Clipboard!</span>
                </>
              ) : (
                <>
                  <Copy className="w-5 h-5 text-indigo-200" />
                  <span>Copy Consolidated Batch AI Report</span>
                </>
              )}
            </button>
          )}
        </div>

        {/* Overview Stats Bar */}
        {totalFiles > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 mt-6 pt-6 border-t border-slate-800">
            <div className="bg-slate-800/80 rounded-xl p-3.5 border border-slate-700/60">
              <span className="text-xs text-slate-400 font-semibold uppercase tracking-wider block">Total Test Groups</span>
              <span className="text-2xl font-black text-white">{totalFiles}</span>
            </div>
            <div className="bg-slate-800/80 rounded-xl p-3.5 border border-slate-700/60">
              <span className="text-xs text-slate-400 font-semibold uppercase tracking-wider block">Average Match Rate</span>
              <span className={`text-2xl font-black ${overallAvgMatch === 100 ? 'text-emerald-400' : overallAvgMatch >= 95 ? 'text-blue-400' : 'text-amber-400'}`}>
                {overallAvgMatch}%
              </span>
            </div>
            <div className="bg-slate-800/80 rounded-xl p-3.5 border border-slate-700/60">
              <span className="text-xs text-slate-400 font-semibold uppercase tracking-wider block">DOCX+TXT Pairs</span>
              <span className="text-2xl font-black text-indigo-300">{pairedDocxCount}</span>
            </div>
            <div className="bg-slate-800/80 rounded-xl p-3.5 border border-slate-700/60">
              <span className="text-xs text-slate-400 font-semibold uppercase tracking-wider block">100% Perfect Matches</span>
              <span className="text-2xl font-black text-emerald-400">{perfectMatchCount} / {validResults.length}</span>
            </div>
            <div className="bg-slate-800/80 rounded-xl p-3.5 border border-slate-700/60">
              <span className="text-xs text-slate-400 font-semibold uppercase tracking-wider block">Discrepancies</span>
              <span className={`text-2xl font-black ${mismatchedCount === 0 ? 'text-slate-400' : 'text-amber-400'}`}>
                {mismatchedCount}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* File Upload Dropzone */}
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
        className="bg-white rounded-2xl border-2 border-dashed border-indigo-200 hover:border-indigo-400 transition p-8 text-center shadow-sm mb-8"
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".txt,.docx,.doc"
          onChange={handleFileInputChange}
          className="hidden"
          id="batch-file-input"
        />

        <div className="w-14 h-14 bg-indigo-50 rounded-2xl flex items-center justify-center text-indigo-600 mx-auto mb-4 border border-indigo-100 shadow-sm">
          <UploadCloud className="w-7 h-7 text-indigo-600" />
        </div>

        <h3 className="text-lg font-bold text-slate-800">
          Upload Batch Benchmark <span className="text-indigo-600">.docx</span> &amp; <span className="text-indigo-600">.txt</span> Files
        </h3>
        <p className="text-xs text-slate-500 mt-1 max-w-lg mx-auto leading-relaxed">
          Select or drop all your files at once (e.g., <code className="bg-slate-100 px-1 py-0.5 rounded text-indigo-700 font-mono">0101.docx</code> and <code className="bg-slate-100 px-1 py-0.5 rounded text-indigo-700 font-mono">0101.txt</code>). Files sharing the same base name are automatically paired together for exact benchmark evaluation!
        </p>

        <div className="mt-5 flex flex-wrap justify-center items-center gap-3">
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={isProcessing}
            className="inline-flex items-center space-x-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white rounded-xl text-xs font-bold transition shadow-md shadow-indigo-500/20"
          >
            {isProcessing ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin text-white" />
                <span>Processing Batch...</span>
              </>
            ) : (
              <>
                <FileText className="w-4 h-4 text-indigo-100" />
                <span>Select Multiple Files (.docx &amp; .txt)</span>
              </>
            )}
          </button>

          {batchResults.length > 0 && (
            <button
              onClick={() => setBatchResults([])}
              className="inline-flex items-center space-x-1.5 px-4 py-2.5 bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 border border-slate-200 rounded-xl text-xs font-bold transition"
            >
              <Trash2 className="w-4 h-4" />
              <span>Clear Batch Results ({batchResults.length})</span>
            </button>
          )}
        </div>

        {statusMessage && (
          <div className="mt-4 inline-flex items-center space-x-2 text-xs font-semibold text-indigo-600 bg-indigo-50 px-3 py-1.5 rounded-full border border-indigo-200 animate-pulse">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            <span>{statusMessage}</span>
          </div>
        )}
      </div>

      {/* Batch Results List */}
      {batchResults.length > 0 ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-base font-extrabold text-slate-900 flex items-center space-x-2">
              <span>Benchmark Test Results ({batchResults.length})</span>
            </h3>
            <span className="text-xs font-semibold text-slate-500">
              Click "Copy Comparison Report" on any file to copy diagnostic prompt + code to clipboard
            </span>
          </div>

          {batchResults.map((item, idx) => {
            const isUnpaired = item.mode === 'docx_unpaired';
            const isPerfect = !isUnpaired && item.similarity === 100;

            return (
              <div
                key={item.id}
                className={`bg-white rounded-xl border transition shadow-xs overflow-hidden ${
                  isUnpaired
                    ? 'border-amber-300 bg-amber-50/20'
                    : isPerfect
                    ? 'border-slate-200 hover:border-emerald-300'
                    : 'border-amber-200 hover:border-amber-300'
                }`}
              >
                {/* File Header Row */}
                <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50/50">
                  <div className="flex items-start space-x-3.5">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 font-bold text-xs ${
                        isUnpaired
                          ? 'bg-amber-100 text-amber-800 border border-amber-300'
                          : isPerfect
                          ? 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                          : 'bg-amber-100 text-amber-800 border border-amber-200'
                      }`}
                    >
                      #{idx + 1}
                    </div>

                    <div>
                      <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                        <h4 className="text-sm font-bold text-slate-900 flex items-center space-x-1.5">
                          {item.mode === 'docx_vs_txt' ? (
                            <>
                              <FileCode className="w-4 h-4 text-indigo-600 shrink-0" />
                              <span className="text-indigo-900">{item.docxFilename}</span>
                              <Link2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span className="text-emerald-700">{item.txtFilename}</span>
                            </>
                          ) : (
                            <span>{getItemDisplayName(item)}</span>
                          )}
                        </h4>

                        {/* Mode Badge */}
                        <span
                          className={`inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border ${
                            item.mode === 'docx_vs_txt'
                              ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                              : item.mode === 'txt_self'
                              ? 'bg-slate-100 text-slate-700 border-slate-200'
                              : 'bg-amber-100 text-amber-800 border-amber-300'
                          }`}
                        >
                          {item.mode === 'docx_vs_txt'
                            ? 'DOCX ➔ TXT Pair'
                            : item.mode === 'txt_self'
                            ? 'TXT Self-Regression'
                            : 'Unpaired DOCX'}
                        </span>

                        {/* Similarity Badge */}
                        {!isUnpaired && (
                          <span
                            className={`inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-xs font-extrabold border ${
                              isPerfect
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {isPerfect ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                            )}
                            <span>{item.similarity}% Match</span>
                          </span>
                        )}
                      </div>

                      <div className="flex items-center space-x-3 text-xs text-slate-500 mt-1">
                        <span>Parsed Questions: <strong>{item.parsedQuestionCount}</strong></span>
                        <span>•</span>
                        <span>Generated: <strong>{item.genLineCount}</strong> lines</span>
                        <span>•</span>
                        <span>Benchmark: <strong>{item.refLineCount}</strong> lines</span>
                      </div>
                    </div>
                  </div>

                  {/* Right Actions for this file */}
                  <div className="flex items-center space-x-2 self-end sm:self-center">
                    {!isUnpaired && (
                      <button
                        onClick={() => handleCopySingleReport(item)}
                        className={`inline-flex items-center space-x-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition shadow-2xs ${
                          item.copiedSingleReport
                            ? 'bg-emerald-600 text-white border border-emerald-700'
                            : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200'
                        }`}
                        title="Copy diagnostic comparison report with prompt instructions"
                      >
                        {item.copiedSingleReport ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-white" />
                            <span>Copied Report!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 text-indigo-600" />
                            <span>Copy Comparison Report</span>
                          </>
                        )}
                      </button>
                    )}

                    <button
                      onClick={() => toggleExpand(item.id)}
                      className="inline-flex items-center space-x-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition"
                    >
                      <Eye className="w-3.5 h-3.5 text-slate-500" />
                      <span>{item.isExpanded ? 'Hide Details' : 'View Side-by-Side'}</span>
                      {item.isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Expanded Side-by-Side Diff Section */}
                {item.isExpanded && (
                  <div className="p-4 sm:p-6 border-t border-slate-200 bg-white">
                    {isUnpaired ? (
                      <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 leading-relaxed">
                        <strong className="block font-bold text-amber-950 mb-1">
                          Missing Benchmark Reference File ({item.baseName}.txt)
                        </strong>
                        This <code className="font-mono bg-amber-100 px-1 py-0.5 rounded">{item.docxFilename}</code> manuscript was converted to Educator code, but there is no corresponding <code className="font-mono bg-amber-100 px-1 py-0.5 rounded">{item.baseName}.txt</code> benchmark file to compare against. Upload <code className="font-mono bg-amber-100 px-1 py-0.5 rounded">{item.baseName}.txt</code> alongside it to calculate exact match statistics!
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-100">
                          <h5 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Line-by-Line Visual Diff ({item.mode === 'docx_vs_txt' ? 'DOCX Output vs TXT Benchmark' : 'Pipeline Output vs Raw Benchmark'})
                          </h5>
                          <span className="text-xs text-slate-400 font-mono">
                            {item.matches} / {item.totalLines} lines matching
                          </span>
                        </div>

                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                          {/* Left: Generated Output */}
                          <div>
                            <div className="flex items-center justify-between mb-1.5 px-1">
                              <span className="text-xs font-bold text-slate-700 flex items-center space-x-1">
                                <Sparkles className="w-3.5 h-3.5 text-purple-600" />
                                <span>Generated Code ({item.genLineCount} lines)</span>
                              </span>
                            </div>
                            <div className="border border-slate-200 rounded-lg bg-slate-900 p-3 font-mono text-xs overflow-x-auto max-h-96 leading-relaxed">
                              {item.diffs.map((d) => (
                                <div
                                  key={`gen_${d.lineNum}`}
                                  className={`flex space-x-2 py-0.5 px-1.5 rounded text-[11px] ${
                                    d.isMatch
                                      ? 'text-slate-300'
                                      : 'bg-rose-950/80 text-rose-200 border-l-2 border-rose-500'
                                  }`}
                                >
                                  <span className="text-slate-600 select-none w-7 text-right shrink-0 font-mono">
                                    {d.lineNum}
                                  </span>
                                  <span className="whitespace-pre-wrap break-all">
                                    {d.gen ?? <span className="text-rose-400 italic">&lt;MISSING LINE&gt;</span>}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>

                          {/* Right: Literal Baseline */}
                          <div>
                            <div className="flex items-center justify-between mb-1.5 px-1">
                              <span className="text-xs font-bold text-slate-700 flex items-center space-x-1">
                                <FileText className="w-3.5 h-3.5 text-emerald-600" />
                                <span>Raw Benchmark Reference ({item.refLineCount} lines)</span>
                              </span>
                            </div>
                            <div className="border border-slate-200 rounded-lg bg-slate-900 p-3 font-mono text-xs overflow-x-auto max-h-96 leading-relaxed">
                              {item.diffs.map((d) => (
                                <div
                                  key={`ref_${d.lineNum}`}
                                  className={`flex space-x-2 py-0.5 px-1.5 rounded text-[11px] ${
                                    d.isMatch
                                      ? 'text-slate-300'
                                      : 'bg-emerald-950/80 text-emerald-200 border-l-2 border-emerald-500'
                                  }`}
                                >
                                  <span className="text-slate-600 select-none w-7 text-right shrink-0 font-mono">
                                    {d.lineNum}
                                  </span>
                                  <span className="whitespace-pre-wrap break-all">
                                    {d.ref ?? <span className="text-emerald-400 italic">&lt;MISSING LINE&gt;</span>}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-8 text-center text-slate-500">
          <p className="text-sm font-semibold">No benchmark tests uploaded yet.</p>
          <p className="text-xs mt-1 text-slate-400 max-w-md mx-auto">
            Upload matching pairs of <code className="bg-slate-200 px-1 py-0.5 rounded text-slate-700 font-mono">.docx</code> manuscripts and <code className="bg-slate-200 px-1 py-0.5 rounded text-slate-700 font-mono">.txt</code> benchmark code above to run batch regression tests.
          </p>
        </div>
      )}
    </div>
  );
};
