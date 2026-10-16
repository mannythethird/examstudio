import React, { useState, useRef } from 'react';
import {
  Copy,
  Check,
  Download,
  FileCode,
  ShieldCheck,
  GitCompare,
  ClipboardPaste,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Edit3,
  Eye,
  FileText
} from 'lucide-react';

interface CodeOutputPaneProps {
  code: string;
  onOpenAudit?: () => void;
}

export const CodeOutputPane: React.FC<CodeOutputPaneProps> = ({ code, onOpenAudit }) => {
  const [copied, setCopied] = useState(false);
  const [isComparing, setIsComparing] = useState(false);
  const [referenceCode, setReferenceCode] = useState('');
  const [refViewMode, setRefViewMode] = useState<'edit' | 'diff'>('diff');

  const leftScrollRef = useRef<HTMLDivElement>(null);
  const rightScrollRef = useRef<HTMLDivElement>(null);
  const isSyncingScroll = useRef(false);

  const handleLeftScroll = () => {
    if (isSyncingScroll.current) return;
    isSyncingScroll.current = true;
    if (leftScrollRef.current && rightScrollRef.current) {
      rightScrollRef.current.scrollTop = leftScrollRef.current.scrollTop;
    }
    requestAnimationFrame(() => {
      isSyncingScroll.current = false;
    });
  };

  const handleRightScroll = () => {
    if (isSyncingScroll.current) return;
    isSyncingScroll.current = true;
    if (leftScrollRef.current && rightScrollRef.current) {
      leftScrollRef.current.scrollTop = rightScrollRef.current.scrollTop;
    }
    requestAnimationFrame(() => {
      isSyncingScroll.current = false;
    });
  };

  const handleCopy = (textToCopy: string) => {
    navigator.clipboard.writeText(textToCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `assessment_compiled_${Date.now()}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handlePasteClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setReferenceCode(text);
        setRefViewMode('diff');
      }
    } catch (err) {
      alert('Unable to read clipboard automatically. Please paste directly into the text box using Ctrl+V or Cmd+V.');
    }
  };

  const genLineCount = code ? code.split('\n').length : 0;
  const refLineCount = referenceCode ? referenceCode.split('\n').length : 0;

  // Calculate line-by-line diff
  const calculateDiff = () => {
    if (!referenceCode.trim()) {
      return {
        similarity: 100,
        matches: 0,
        totalLines: 0,
        diffs: [],
        hasRef: false,
      };
    }

    const cleanGen = code ? code.trimEnd() : '';
    const cleanRef = referenceCode ? referenceCode.trimEnd() : '';

    const genLines = cleanGen ? cleanGen.split('\n') : [];
    const refLines = cleanRef ? cleanRef.split('\n') : [];
    const maxLines = Math.max(genLines.length, refLines.length);

    let matches = 0;
    const diffs: Array<{
      lineNum: number;
      gen: string | undefined;
      ref: string | undefined;
      isMatch: boolean;
    }> = [];

    const normalizeLine = (str: string | undefined) => {
      if (str === undefined) return undefined;
      return str
        .trimEnd()
        .replace(/\s+#\^/g, '#^')
        .replace(/\s+###(\d+)#\^/g, '###$1#^');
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

    const similarity = maxLines > 0 ? Math.round((matches / maxLines) * 100) : 0;

    return {
      similarity,
      matches,
      totalLines: maxLines,
      diffs,
      hasRef: true,
    };
  };

  const diffResult = calculateDiff();

  const [copiedReport, setCopiedReport] = useState(false);

  const handleCopyReport = () => {
    const reportText = [
      `Please analyze this side-by-side comparison between the auto-generated assessment code and my hand-written benchmark code. Identify the root causes of all discrepancies (e.g., tag formatting, HTML structure, metadata placement, option syntax) and update the generator/parser logic so future outputs match my benchmark code.`,
      ``,
      `=== CODE GENERATOR COMPARISON REPORT ===`,
      `Timestamp: ${new Date().toISOString()}`,
      `Match Rate: ${diffResult.similarity}% (${diffResult.matches} / ${diffResult.totalLines} lines matching)`,
      `Generated Output: ${genLineCount} lines`,
      `Manual Reference: ${refLineCount} lines`,
      ``,
      `--- DIFFERENCES SUMMARY ---`,
      ...diffResult.diffs
        .filter((d) => !d.isMatch)
        .map(
          (d) =>
            `Line ${d.lineNum}:\n  [GENERATED]: ${d.gen ?? '<MISSING>'}\n  [BENCHMARK]: ${d.ref ?? '<MISSING>'}`
        ),
      ``,
      `--- FULL MANUAL BENCHMARK CODE ---`,
      referenceCode,
      ``,
      `--- FULL GENERATED OUTPUT CODE ---`,
      code,
    ].join('\n');

    navigator.clipboard.writeText(reportText);
    setCopiedReport(true);
    setTimeout(() => setCopiedReport(false), 2500);
  };

  return (
    <div id="code-output-container" className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 mb-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 mb-4 border-b border-slate-200 gap-3">
        <div>
          <div className="flex items-center space-x-2">
            <h2 className="text-lg font-bold text-slate-900">3. Educator Code Output</h2>
            <span className="px-2 py-0.5 text-xs font-semibold bg-purple-100 text-purple-800 rounded-full">
              {genLineCount} lines generated
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Compiled flat-file code ready for deployment or manual verification against custom benchmarks.
          </p>
        </div>

        <div className="flex items-center space-x-2 flex-wrap gap-y-2">
          {/* Side-by-Side Compare Toggle Button */}
          <button
            onClick={() => setIsComparing((prev) => !prev)}
            className={`inline-flex items-center space-x-1.5 px-3 py-2 text-xs font-bold rounded-lg border transition shadow-xs ${
              isComparing
                ? 'bg-purple-700 text-white border-purple-800'
                : 'bg-purple-50 hover:bg-purple-100 text-purple-900 border-purple-300'
            }`}
            title="Compare auto-generated code side by side with manually pasted benchmark code"
          >
            <GitCompare className="w-4 h-4 text-purple-600" />
            <span>Compare</span>
          </button>

          {onOpenAudit && (
            <button
              id="btn-educator-qa-audit"
              onClick={onOpenAudit}
              className="inline-flex items-center space-x-1.5 px-3 py-2 text-xs font-bold rounded-lg text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-300 transition"
              title="Run Quality Audit & Psychometric Check on flat-file code"
            >
              <ShieldCheck className="w-4 h-4 text-amber-600" />
              <span>Audit</span>
            </button>
          )}

          <button
            onClick={() => handleCopy(code)}
            className={`inline-flex items-center space-x-1.5 px-3 py-2 text-xs font-bold rounded-lg transition shadow-xs ${
              copied
                ? 'bg-emerald-600 text-white'
                : 'bg-blue-600 hover:bg-blue-700 text-white'
            }`}
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Copied!' : 'Copy'}</span>
          </button>

          <button
            onClick={handleDownload}
            className="inline-flex items-center space-x-1.5 px-3 py-2 text-xs font-bold rounded-lg text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 transition"
          >
            <Download className="w-4 h-4 text-slate-600" />
            <span>Download</span>
          </button>
        </div>
      </div>

      {/* Compare Mode Statistics Bar (only when reference code is present) */}
      {isComparing && diffResult.hasRef && (
        <div className="mb-4 p-4 rounded-xl border bg-slate-50 border-slate-200 transition">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center space-x-3 text-xs">
              {diffResult.similarity === 100 ? (
                <div className="flex items-center space-x-2 px-3 py-1.5 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold text-sm">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span>100% Match — Perfect Alignment!</span>
                </div>
              ) : (
                <div className="flex items-center space-x-2 px-3 py-1.5 rounded-lg bg-amber-100 text-amber-900 border border-amber-300 font-bold text-sm">
                  <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
                  <span>{diffResult.similarity}% Match ({diffResult.matches} / {diffResult.totalLines} lines match)</span>
                </div>
              )}
              <span className="text-slate-600 text-xs hidden md:inline">
                Generated: <strong>{genLineCount} lines</strong> | Manual Reference: <strong>{refLineCount} lines</strong>
              </span>
            </div>

            <div className="flex items-center space-x-2">
              <button
                onClick={() => setRefViewMode((m) => (m === 'edit' ? 'diff' : 'edit'))}
                className="inline-flex items-center space-x-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md transition"
              >
                {refViewMode === 'edit' ? <Eye className="w-3.5 h-3.5 text-blue-600" /> : <Edit3 className="w-3.5 h-3.5 text-purple-600" />}
                <span>{refViewMode === 'edit' ? 'View Diff Highlight' : 'Edit Reference Text'}</span>
              </button>

              <button
                onClick={handleCopyReport}
                className={`inline-flex items-center space-x-1 px-2.5 py-1.5 text-xs font-bold rounded-md transition shadow-2xs ${
                  copiedReport
                    ? 'bg-emerald-600 text-white border border-emerald-700'
                    : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200'
                }`}
                title="Copy structured diagnostic report with prompt for AI debugging"
              >
                {copiedReport ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-white" />
                    <span>Copied Report with Prompt!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Copy Comparison Report</span>
                  </>
                )}
              </button>

              <button
                onClick={() => {
                  setReferenceCode('');
                  setRefViewMode('edit');
                }}
                className="inline-flex items-center space-x-1 px-2.5 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-md transition"
                title="Clear manual reference code"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Code Viewers */}
      {!isComparing ? (
        /* Single View Mode */
        <div className="flex h-[520px] rounded-lg overflow-hidden border border-slate-800 bg-slate-950 font-mono text-xs">
          <div className="w-10 shrink-0 py-3 select-none text-right pr-2.5 text-slate-500 font-mono text-xs border-r border-slate-800/60 bg-slate-950 leading-relaxed overflow-hidden">
            {Array.from({ length: Math.max(1, genLineCount) }).map((_, i) => (
              <div key={`single_num_${i + 1}`}>{i + 1}</div>
            ))}
          </div>
          <textarea
            readOnly
            value={code}
            className="flex-1 h-full p-3 pl-3 bg-slate-950 text-emerald-400 font-mono text-xs focus:outline-none resize-none leading-relaxed select-all"
          />
        </div>
      ) : (
        /* Side-by-Side Compare Mode */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Left: Generated Code Output */}
          <div className="flex flex-col rounded-xl overflow-hidden border border-slate-800 bg-slate-950 font-mono text-xs">
            <div className="bg-slate-900 px-4 py-2 text-slate-300 text-xs flex justify-between items-center border-b border-slate-800">
              <div className="flex items-center space-x-2 font-semibold">
                <FileCode className="w-4 h-4 text-emerald-400" />
                <span>Auto-Generated Output</span>
                <span className="text-[10px] px-2 py-0.2 bg-emerald-950 text-emerald-400 border border-emerald-800 rounded-full font-mono">
                  {genLineCount} lines
                </span>
              </div>
              <button
                onClick={() => handleCopy(code)}
                className="text-[11px] text-slate-400 hover:text-white flex items-center gap-1 transition"
              >
                <Copy className="w-3 h-3" />
                <span>Copy</span>
              </button>
            </div>

            {!diffResult.hasRef ? (
              <div className="flex h-[520px] bg-slate-950 font-mono text-xs overflow-hidden">
                <div className="w-10 shrink-0 py-3 select-none text-right pr-2.5 text-slate-500 font-mono text-xs border-r border-slate-800/60 bg-slate-950 leading-relaxed overflow-hidden">
                  {Array.from({ length: Math.max(1, genLineCount) }).map((_, i) => (
                    <div key={`gen_num_${i + 1}`}>{i + 1}</div>
                  ))}
                </div>
                <textarea
                  readOnly
                  value={code}
                  className="flex-1 h-full p-3 pl-3 bg-slate-950 text-emerald-400 font-mono text-xs focus:outline-none resize-none leading-relaxed select-all"
                />
              </div>
            ) : (
              <div
                ref={leftScrollRef}
                onScroll={handleLeftScroll}
                className="h-[520px] overflow-y-auto p-2 space-y-0.5 bg-slate-950 font-mono text-xs select-text"
              >
                {diffResult.diffs.map((d) => (
                  <div
                    key={`gen_line_${d.lineNum}`}
                    className={`flex items-start px-2 py-0.5 rounded text-xs font-mono leading-relaxed ${
                      d.isMatch
                        ? 'bg-emerald-950/30 text-emerald-300'
                        : d.gen !== undefined
                        ? 'bg-rose-950/50 text-rose-300 border-l-2 border-rose-500 pl-1.5'
                        : 'bg-slate-900/20 text-slate-600 italic'
                    }`}
                  >
                    <span className="w-10 shrink-0 text-slate-500 text-xs font-mono select-none text-right pr-2.5 border-r border-slate-800/60 mr-2">
                      {d.lineNum}
                    </span>
                    <span className="whitespace-pre-wrap break-all flex-1 text-xs font-mono leading-relaxed">
                      {d.gen !== undefined ? d.gen : <span className="opacity-40">&lt;missing line&gt;</span>}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right: Manual / Benchmark Code */}
          <div className="flex flex-col rounded-xl overflow-hidden border border-slate-800 bg-slate-950 font-mono text-xs">
            <div className="bg-slate-900 px-4 py-2 text-slate-300 text-xs flex justify-between items-center border-b border-slate-800">
              <div className="flex items-center space-x-2 font-semibold">
                <FileText className="w-4 h-4 text-blue-400" />
                <span>Manual Reference Code (Hand-Crafted)</span>
                {referenceCode && (
                  <span className="text-[10px] px-2 py-0.2 bg-blue-950 text-blue-400 border border-blue-800 rounded-full font-mono">
                    {refLineCount} lines
                  </span>
                )}
              </div>
              {referenceCode && (
                <button
                  onClick={handlePasteClipboard}
                  className="text-[11px] text-blue-400 hover:text-blue-300 flex items-center gap-1 transition"
                  title="Re-paste from clipboard"
                >
                  <ClipboardPaste className="w-3 h-3" />
                  <span>Paste</span>
                </button>
              )}
            </div>

            {refViewMode === 'edit' || !referenceCode.trim() ? (
              <div className="flex h-[520px] bg-slate-950 font-mono text-xs overflow-hidden">
                <div className="w-10 shrink-0 py-3 select-none text-right pr-2.5 text-slate-500 font-mono text-xs border-r border-slate-800/60 bg-slate-950 leading-relaxed overflow-hidden">
                  {Array.from({ length: Math.max(1, refLineCount) }).map((_, i) => (
                    <div key={`ref_num_${i + 1}`}>{i + 1}</div>
                  ))}
                </div>
                <textarea
                  value={referenceCode}
                  onChange={(e) => {
                    setReferenceCode(e.target.value);
                  }}
                  placeholder="Paste your manually created perfect code here to run a line-by-line side-by-side comparison with the generator..."
                  className="flex-1 h-full p-3 pl-3 bg-slate-950 text-blue-300 placeholder-slate-600 font-mono text-xs focus:outline-none resize-none leading-relaxed"
                />
              </div>
            ) : (
              <div
                ref={rightScrollRef}
                onScroll={handleRightScroll}
                className="h-[520px] overflow-y-auto p-2 space-y-0.5 bg-slate-950 font-mono text-xs select-text"
              >
                {diffResult.diffs.map((d) => (
                  <div
                    key={`ref_line_${d.lineNum}`}
                    className={`flex items-start px-2 py-0.5 rounded text-xs font-mono leading-relaxed ${
                      d.isMatch
                        ? 'bg-emerald-950/30 text-emerald-300'
                        : d.ref !== undefined
                        ? 'bg-amber-950/50 text-amber-300 border-l-2 border-amber-500 pl-1.5'
                        : 'bg-slate-900/20 text-slate-600 italic'
                    }`}
                  >
                    <span className="w-10 shrink-0 text-slate-500 text-xs font-mono select-none text-right pr-2.5 border-r border-slate-800/60 mr-2">
                      {d.lineNum}
                    </span>
                    <span className="whitespace-pre-wrap break-all flex-1 text-xs font-mono leading-relaxed">
                      {d.ref !== undefined ? d.ref : <span className="opacity-40">&lt;missing line&gt;</span>}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};



