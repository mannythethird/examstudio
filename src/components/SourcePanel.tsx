import React, { useState } from 'react';
import {
  Upload,
  FileText,
  Trash2,
  CheckSquare,
  Square,
  ChevronDown,
  ChevronUp,
  Edit3,
  Search,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Shuffle,
  Eye,
  EyeOff,
  CheckCircle2,
  Loader2,
  FileCode2,
  Activity,
  Cpu,
  Bot,
  Info,
  X,
  Code2,
  Copy,
  Check,
  Bug,
} from 'lucide-react';
import { ExamSource, AssessmentQuestion } from '../types';
import {
  processUploadedFile,
  DocxAuditReport,
  DeveloperDiagnosticData,
} from '../utils/docxHandler';

interface SourcePanelProps {
  source: ExamSource;
  index: number;
  totalSources: number;
  onUpdateContent: (id: string, content: string, fileName?: string) => void;
  onUpdateTitle: (id: string, title: string) => void;
  onToggleQuestion: (sourceId: string, questionId: number) => void;
  onSelectAllQuestions: (sourceId: string, select: boolean) => void;
  onRemovePanel: (id: string) => void;
  onEditQuestion: (question: AssessmentQuestion, sourceId: string) => void;
  onReorderQuestions: (sourceId: string, newQuestions: AssessmentQuestion[]) => void;
  onMissingApiKey?: (msg?: string) => void;
  repoFolder?: string;
}

export const SourcePanel: React.FC<SourcePanelProps> = ({
  source,
  index,
  totalSources,
  onUpdateContent,
  onUpdateTitle,
  onToggleQuestion,
  onSelectAllQuestions,
  onRemovePanel,
  onEditQuestion,
  onReorderQuestions,
  onMissingApiKey,
  repoFolder,
}) => {
  const [filterQuery, setFilterQuery] = useState('');
  const [expandedCardIds, setExpandedCardIds] = useState<Record<number, boolean>>({});
  const [draggedQIndex, setDraggedQIndex] = useState<number | null>(null);
  const [isProcessingFile, setIsProcessingFile] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [auditReport, setAuditReport] = useState<DocxAuditReport | null>(null);
  const [diagnosticReport, setDiagnosticReport] = useState<DeveloperDiagnosticData | null>(null);
  const [showAuditModal, setShowAuditModal] = useState(false);
  const [activeModalTab, setActiveModalTab] = useState<'audit' | 'diagnostic'>('audit');
  const [copiedDiagnostic, setCopiedDiagnostic] = useState(false);

  const handleFileProcess = async (file: File) => {
    setIsProcessingFile(true);
    setUploadStatus('Loading file...');
    try {
      const res = await processUploadedFile(file, (status) => setUploadStatus(status), repoFolder);
      if (res.text) {
        onUpdateContent(source.id, res.text, file.name);
        if (res.audit) {
          setAuditReport(res.audit);
        }
        if (res.diagnostic) {
          setDiagnosticReport(res.diagnostic);
        }
      }
    } catch (error: any) {
      console.error('File processing error:', error);
      const msg = error?.message || '';
      if (msg.startsWith('MISSING_API_KEY')) {
        const cleanMsg = msg.replace('MISSING_API_KEY:', '');
        if (onMissingApiKey) {
          onMissingApiKey(cleanMsg);
        } else {
          alert(cleanMsg || 'Gemini API Key required for DOCX AI conversion.');
        }
      } else {
        alert('Failed to process uploaded file.');
      }
    } finally {
      setIsProcessingFile(false);
      setUploadStatus('');
    }
  };

  const copyDiagnosticToClipboard = () => {
    if (!diagnosticReport) return;
    const fullPayload = {
      ...diagnosticReport,
      parsedQuestionsCount: source.questions.length,
      parsedQuestionsSummary: source.questions.map((q) => ({
        id: q.id,
        promptSnippet: q.prompt.slice(0, 150),
        choicesCount: q.choices.length,
        choicesText: q.choices.map((c) => c.text.slice(0, 100)),
      })),
    };
    navigator.clipboard.writeText(JSON.stringify(fullPayload, null, 2));
    setCopiedDiagnostic(true);
    setTimeout(() => setCopiedDiagnostic(false), 3000);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFileProcess(file);
    }
  };

  const handleDropFile = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const file = e.dataTransfer.files?.[0];
    if (file) {
      handleFileProcess(file);
    }
  };

  const handleDragOverFile = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const toggleCardExpanded = (qId: number) => {
    setExpandedCardIds((prev) => ({
      ...prev,
      [qId]: !prev[qId],
    }));
  };

  const allAreExpanded =
    source.questions.length > 0 &&
    source.questions.every((q) => expandedCardIds[q.id]);

  const expandAll = () => {
    const allExp: Record<number, boolean> = {};
    source.questions.forEach((q) => {
      allExp[q.id] = true;
    });
    setExpandedCardIds(allExp);
  };

  const collapseAll = () => {
    setExpandedCardIds({});
  };

  // Drag and drop handlers for question units
  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedQIndex(index);
    e.dataTransfer.setData('text/plain', index.toString());
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDropQuestion = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    if (draggedQIndex === null || draggedQIndex === targetIndex) return;

    const newQuestions = [...source.questions];
    const [movedQ] = newQuestions.splice(draggedQIndex, 1);
    newQuestions.splice(targetIndex, 0, movedQ);

    onReorderQuestions(source.id, newQuestions);
    setDraggedQIndex(null);
  };

  const moveQuestion = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= source.questions.length) return;
    const newQuestions = [...source.questions];
    const [movedQ] = newQuestions.splice(fromIdx, 1);
    newQuestions.splice(toIdx, 0, movedQ);
    onReorderQuestions(source.id, newQuestions);
  };

  const handleShuffle = () => {
    const shuffled = [...source.questions].sort(() => Math.random() - 0.5);
    onReorderQuestions(source.id, shuffled);
  };

  const handleBatchPoints = (pts: number) => {
    const updated = source.questions.map((q) => ({ ...q, points: pts }));
    onReorderQuestions(source.id, updated);
  };

  const handleDeleteQuestion = (qId: number) => {
    const updated = source.questions.filter((q) => q.id !== qId);
    onReorderQuestions(source.id, updated);
  };

  const filteredQuestions = source.questions.filter((q) => {
    if (!filterQuery.trim()) return true;
    const query = filterQuery.toLowerCase();
    return (
      q.id.toString().includes(query) ||
      q.prompt.toLowerCase().includes(query) ||
      q.choices.some((c) => c.text.toLowerCase().includes(query))
    );
  });

  const selectedCount = source.selectedQuestionIds.length;
  const isAllSelected = source.questions.length > 0 && selectedCount === source.questions.length;

  return (
    <div
      id={`source-panel-${source.id}`}
      className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden mb-6 transition hover:shadow-md"
    >
      {/* Panel Header */}
      <div className="bg-slate-50 border-b border-slate-200 px-5 py-4 flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <span className="w-7 h-7 rounded-full bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center border border-blue-200">
            #{index + 1}
          </span>
          <div>
            <input
              type="text"
              value={source.title}
              onChange={(e) => onUpdateTitle(source.id, e.target.value)}
              className="font-bold text-slate-800 text-base bg-transparent hover:bg-white hover:border-slate-300 border border-transparent rounded px-1.5 py-0.5 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="Exam Source Title..."
            />
            <p className="text-xs text-slate-500 pl-1 flex items-center gap-2 mt-0.5">
              <span>Parsed Questions: <span className="font-semibold text-slate-700">{source.questions.length}</span> | Selected: <span className="font-semibold text-blue-600">{selectedCount}</span></span>
              {auditReport && (
                <button
                  onClick={() => {
                    setActiveModalTab('audit');
                    setShowAuditModal(true);
                  }}
                  className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition cursor-pointer"
                  title="View Logic vs AI breakdown report"
                >
                  <Activity className="w-3 h-3 text-indigo-600 animate-pulse" />
                  <span>
                    {auditReport.isPreformatted
                      ? '100% Logic (Direct Educator)'
                      : `Logic: ${auditReport.logicPercentage}% | AI: ${auditReport.aiPercentage}%`}
                  </span>
                </button>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2">
          {source.fileName && (
            <span className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200 shadow-2xs" title={`Uploaded File: ${source.fileName}`}>
              <FileText className="w-3.5 h-3.5 text-blue-500 shrink-0" />
              <span className="truncate max-w-[200px] sm:max-w-[280px]">{source.fileName}</span>
            </span>
          )}

          {diagnosticReport && (
            <button
              onClick={() => {
                setActiveModalTab('diagnostic');
                setShowAuditModal(true);
              }}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-300 transition"
              title="Open Developer Diagnostic Log & Copy Payload"
            >
              <Bug className="w-4 h-4 text-amber-600" />
              <span>Developer Diagnostic Log</span>
            </button>
          )}

          {totalSources > 1 && (
            <button
              id={`btn-remove-source-${source.id}`}
              onClick={() => onRemovePanel(source.id)}
              className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded text-xs font-medium text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition"
              title="Remove this exam source"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Remove Source</span>
            </button>
          )}
        </div>
      </div>

      <div className="p-5">
        {/* Input options grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-5">
          {/* Option A: File Upload Box */}
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
              Option A: Upload Document (.docx / .txt / .json)
            </label>
            <div
              onDrop={handleDropFile}
              onDragOver={handleDragOverFile}
              onClick={() => !isProcessingFile && document.getElementById(`file_input_${source.id}`)?.click()}
              className={`border-2 border-dashed ${
                isProcessingFile
                  ? 'border-blue-400 bg-blue-50/60'
                  : 'border-slate-300 hover:border-blue-500 bg-slate-50/50 hover:bg-blue-50/40'
              } rounded-lg p-5 text-center cursor-pointer transition flex flex-col items-center justify-center min-h-[110px] relative`}
            >
              {isProcessingFile ? (
                <div className="flex flex-col items-center space-y-2 py-1">
                  <Loader2 className="w-6 h-6 text-blue-600 animate-spin" />
                  <span className="text-xs font-bold text-blue-800">{uploadStatus || 'Processing document...'}</span>
                  <span className="text-[11px] text-blue-600">Extracting content and formatting to Educator syntax</span>
                </div>
              ) : (
                <>
                  <Upload className="w-6 h-6 text-slate-400 hover:text-blue-600 mb-1.5" />
                  <span className="text-xs font-semibold text-slate-700">Drag & Drop .docx or .txt document, or click to browse</span>
                  <span className="text-[11px] text-slate-400 mt-0.5">Supports Word (.docx) manuscripts & Educator .txt files</span>
                </>
              )}
              <input
                id={`file_input_${source.id}`}
                type="file"
                accept=".docx,.doc,.txt,.json,.csv"
                onChange={handleFileUpload}
                disabled={isProcessingFile}
                className="hidden"
              />
            </div>
          </div>

          {/* Option B: Direct Textarea Paste */}
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
              Option B: Paste Direct Config Text
            </label>
            <textarea
              id={`textarea-${source.id}`}
              value={source.content}
              onChange={(e) => onUpdateContent(source.id, e.target.value)}
              placeholder="Paste raw flat-file assessment data here (e.g. mc:radio:What is... ###101#^)..."
              className="w-full h-[110px] p-3 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-y"
            />
          </div>
        </div>

        {/* Question Picker & Drag-and-Drop Selection Area */}
        {source.questions.length > 0 ? (
          <div className="bg-slate-50/80 border border-slate-200 rounded-lg p-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 mb-3 border-b border-slate-200 gap-2 flex-wrap">
              <div className="flex items-center space-x-2">
                <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                  Questions Matrix ({source.questions.length})
                </span>
                <span className="text-[11px] text-blue-700 font-semibold bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                  Drag & Drop Reorder Enabled
                </span>
              </div>

              {/* Action Controls & Search */}
              <div className="flex items-center space-x-2 flex-wrap gap-y-2">
                {/* Reveal / Collapse Toggle */}
                <button
                  onClick={allAreExpanded ? collapseAll : expandAll}
                  className="inline-flex items-center space-x-1 px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md border border-blue-200 transition"
                  title="Reveal or collapse details"
                >
                  {allAreExpanded ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{allAreExpanded ? 'Collapse All' : 'Reveal All'}</span>
                </button>

                {/* Shuffle Button */}
                <button
                  onClick={handleShuffle}
                  className="inline-flex items-center space-x-1 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md transition"
                  title="Randomize question order in this source"
                >
                  <Shuffle className="w-3.5 h-3.5 text-slate-500" />
                  <span>Shuffle</span>
                </button>

                {/* Batch Points */}
                <div className="flex items-center space-x-1 bg-white px-2 py-0.5 rounded-md border border-slate-300 text-xs">
                  <span className="text-slate-500 font-medium mr-1">Pts:</span>
                  <button
                    onClick={() => handleBatchPoints(1)}
                    className="px-1.5 py-0.5 font-bold text-blue-600 hover:bg-blue-50 rounded"
                    title="Set all questions to 1 pt"
                  >
                    1pt
                  </button>
                  <span className="text-slate-300">|</span>
                  <button
                    onClick={() => handleBatchPoints(2)}
                    className="px-1.5 py-0.5 font-bold text-blue-600 hover:bg-blue-50 rounded"
                    title="Set all questions to 2 pts"
                  >
                    2pts
                  </button>
                </div>

                {/* Search Filter */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                  <input
                    type="text"
                    value={filterQuery}
                    onChange={(e) => setFilterQuery(e.target.value)}
                    placeholder="Search in questions..."
                    className="pl-8 pr-2 py-1 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500 w-32 sm:w-40"
                  />
                </div>

                {/* Select All Checkbox */}
                <button
                  onClick={() => onSelectAllQuestions(source.id, !isAllSelected)}
                  className="inline-flex items-center space-x-1 px-2.5 py-1 text-xs font-medium bg-white hover:bg-slate-100 border border-slate-300 rounded-md text-slate-700 transition"
                >
                  {isAllSelected ? <CheckSquare className="w-3.5 h-3.5 text-blue-600" /> : <Square className="w-3.5 h-3.5 text-slate-400" />}
                  <span>{isAllSelected ? 'Deselect' : 'Select All'}</span>
                </button>
              </div>
            </div>

            {/* Questions List with Drag & Drop */}
            <div className="space-y-2 max-h-[480px] overflow-y-auto pr-1">
              {filteredQuestions.map((q) => {
                const realIdx = source.questions.findIndex((item) => item.id === q.id);
                const isSelected = source.selectedQuestionIds.includes(q.id);
                const isExpanded = !!expandedCardIds[q.id];
                const isDragging = draggedQIndex === realIdx;

                return (
                  <div
                    key={q.id}
                    id={`card-${source.id}-${q.id}`}
                    draggable
                    onDragStart={(e) => handleDragStart(e, realIdx)}
                    onDragOver={handleDragOver}
                    onDrop={(e) => handleDropQuestion(e, realIdx)}
                    className={`bg-white rounded-lg border transition ${
                      isDragging ? 'opacity-40 border-blue-400 bg-blue-50 scale-[0.99]' : ''
                    } ${
                      isSelected
                        ? 'border-blue-500 ring-1 ring-blue-500/20 shadow-xs'
                        : 'border-slate-200 opacity-85 hover:opacity-100'
                    }`}
                  >
                    {/* Question Header Bar */}
                    <div
                      className="px-3.5 py-2.5 flex items-center justify-between cursor-pointer select-none"
                      onClick={() => toggleCardExpanded(q.id)}
                    >
                      <div className="flex items-center space-x-2.5 overflow-hidden">
                        {/* Drag Handle */}
                        <div
                          className="cursor-grab active:cursor-grabbing text-slate-400 hover:text-slate-600 p-0.5"
                          title="Drag handle to reorder question position"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <GripVertical className="w-4 h-4" />
                        </div>

                        <label
                          onClick={(e) => e.stopPropagation()}
                          className="flex items-center cursor-pointer p-0.5"
                          title="Toggle question inclusion"
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => onToggleQuestion(source.id, q.id)}
                            className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500 cursor-pointer"
                          />
                        </label>

                        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200 shrink-0">
                          Question #{realIdx + 1}
                        </span>

                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                          {q.points} {q.points === 1 ? 'pt' : 'pts'}
                        </span>

                        <div className="text-xs font-medium text-slate-800 truncate max-w-[220px] sm:max-w-[400px]">
                          <span dangerouslySetInnerHTML={{ __html: q.prompt.replace(/<[^>]*>?/gm, '') || 'Click to view prompt...' }} />
                        </div>
                      </div>

                      {/* Action Controls */}
                      <div className="flex items-center space-x-1 shrink-0">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            moveQuestion(realIdx, realIdx - 1);
                          }}
                          disabled={realIdx === 0}
                          className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-20 disabled:hover:bg-transparent"
                          title="Move Up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>

                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            moveQuestion(realIdx, realIdx + 1);
                          }}
                          disabled={realIdx === source.questions.length - 1}
                          className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-20 disabled:hover:bg-transparent"
                          title="Move Down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>

                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditQuestion(q, source.id);
                          }}
                          className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-slate-100"
                          title="Edit Question"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>

                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteQuestion(q.id);
                          }}
                          className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                          title="Delete Question"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>

                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4 text-slate-400" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-400" />
                        )}
                      </div>
                    </div>

                    {/* Question Detailed Content Expander */}
                    {isExpanded && (
                      <div className="px-4 py-3 border-t border-dashed border-slate-200 bg-slate-50/50 text-xs text-slate-700 space-y-2">
                        {/* Prompt HTML rendering */}
                        <div className="font-semibold text-slate-900 leading-relaxed" dangerouslySetInnerHTML={{ __html: q.prompt }} />

                        {/* Choices preview */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                          {q.choices.map((choice, cIdx) => (
                            <div
                              key={choice.id || cIdx}
                              className={`p-2 rounded border flex items-start space-x-2 ${
                                choice.isCorrect
                                  ? 'bg-emerald-50/80 border-emerald-300 text-emerald-900 font-medium'
                                  : 'bg-white border-slate-200 text-slate-600'
                              }`}
                            >
                              <span className="font-bold text-[11px] text-slate-500 uppercase">{String.fromCharCode(65 + cIdx)}.</span>
                              <div className="flex-1" dangerouslySetInnerHTML={{ __html: choice.text }} />
                              {choice.isCorrect && (
                                <span className="inline-flex items-center space-x-1 text-[10px] font-bold bg-emerald-200 text-emerald-800 px-1.5 py-0.2 rounded shrink-0">
                                  <CheckCircle2 className="w-3 h-3 text-emerald-700" />
                                  <span>Correct</span>
                                </span>
                              )}
                            </div>
                          ))}
                        </div>

                        {q.explanation && (
                          <div className="mt-2 text-[11px] bg-amber-50 text-amber-900 p-2 rounded border border-amber-200">
                            <span className="font-bold">Explanation: </span>
                            {q.explanation}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="text-center py-6 bg-slate-50 border border-slate-200 rounded-lg text-slate-400 text-xs">
            No valid question blocks parsed yet. Upload a .txt file or paste content above to populate this panel.
          </div>
        )}
      </div>

      {/* Logic vs AI Audit & Diagnostic Breakdown Modal */}
      {showAuditModal && (auditReport || diagnosticReport) && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 flex flex-col max-h-[85vh]">
            {/* Modal Header */}
            <div className="bg-slate-900 text-white p-5 flex items-center justify-between">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-500/20 text-indigo-400 border border-indigo-500/30 flex items-center justify-center">
                  {activeModalTab === 'audit' ? (
                    <Activity className="w-5 h-5 text-indigo-400" />
                  ) : (
                    <Bug className="w-5 h-5 text-amber-400" />
                  )}
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">
                    {activeModalTab === 'audit' ? 'Logic vs. AI Conversion Audit' : '🛠 Developer Diagnostic Inspector'}
                  </h3>
                  <p className="text-xs text-slate-400">
                    {activeModalTab === 'audit'
                      ? 'Detailed breakdown of deterministic code vs. AI interpretation'
                      : 'Raw manuscript extraction logs, DOM snippets & server payloads'}
                  </p>
                </div>
              </div>

              {/* Tab Navigation */}
              <div className="flex items-center space-x-2">
                <div className="bg-slate-800 p-1 rounded-lg flex items-center space-x-1 border border-slate-700">
                  <button
                    onClick={() => setActiveModalTab('audit')}
                    className={`px-3 py-1 rounded-md text-xs font-semibold transition ${
                      activeModalTab === 'audit'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Conversion Audit
                  </button>
                  <button
                    onClick={() => setActiveModalTab('diagnostic')}
                    className={`px-3 py-1 rounded-md text-xs font-semibold transition ${
                      activeModalTab === 'diagnostic'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Developer Report
                  </button>
                </div>

                <button
                  onClick={() => setShowAuditModal(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-6 overflow-y-auto flex-1">
              {activeModalTab === 'audit' && auditReport && (
                <>
                  {/* Ratio Progress Bar */}
                  <div>
                    <div className="flex justify-between items-center text-xs font-bold mb-2">
                      <span className="text-blue-700 flex items-center gap-1">
                        <Cpu className="w-4 h-4 text-blue-600" />
                        Pure Logic: {auditReport.logicPercentage}%
                      </span>
                      <span className="text-indigo-700 flex items-center gap-1">
                        <Bot className="w-4 h-4 text-indigo-600" />
                        AI Transformation: {auditReport.aiPercentage}%
                      </span>
                    </div>
                    <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden flex border border-slate-200">
                      <div
                        className="bg-blue-600 h-full transition-all duration-500"
                        style={{ width: `${auditReport.logicPercentage}%` }}
                      />
                      <div
                        className="bg-indigo-600 h-full transition-all duration-500"
                        style={{ width: `${auditReport.aiPercentage}%` }}
                      />
                    </div>
                  </div>

                  {/* 2 Column breakdown */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Logic Steps */}
                    <div className="bg-blue-50/60 border border-blue-200 rounded-xl p-4 space-y-2">
                      <div className="flex items-center space-x-2 text-blue-900 font-bold text-xs uppercase tracking-wider pb-1 border-b border-blue-200">
                        <Cpu className="w-4 h-4 text-blue-600" />
                        <span>Pure Logic Operations</span>
                      </div>
                      <ul className="space-y-1.5 text-xs text-blue-950">
                        {auditReport.logicSteps.map((step, idx) => (
                          <li key={idx} className="flex items-start space-x-2">
                            <span className="text-blue-500 font-bold">•</span>
                            <span>{step}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* AI Steps */}
                    <div className="bg-indigo-50/60 border border-indigo-200 rounded-xl p-4 space-y-2">
                      <div className="flex items-center space-x-2 text-indigo-900 font-bold text-xs uppercase tracking-wider pb-1 border-b border-indigo-200">
                        <Bot className="w-4 h-4 text-indigo-600" />
                        <span>AI Intelligence Rules</span>
                      </div>
                      {auditReport.aiSteps.length > 0 ? (
                        <ul className="space-y-1.5 text-xs text-indigo-950">
                          {auditReport.aiSteps.map((step, idx) => (
                            <li key={idx} className="flex items-start space-x-2">
                              <span className="text-indigo-500 font-bold">•</span>
                              <span>{step}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-indigo-600 italic">No AI interpretation needed (100% logic bypass).</p>
                      )}
                    </div>
                  </div>

                  {/* QA Validation Flags */}
                  {auditReport.qaFlags.length > 0 && (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                      <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2 flex items-center space-x-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        <span>QA & Rulebook Validation Flags</span>
                      </h4>
                      <div className="flex flex-wrap gap-2">
                        {auditReport.qaFlags.map((flag, idx) => (
                          <span
                            key={idx}
                            className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200"
                          >
                            ✓ {flag}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              {activeModalTab === 'diagnostic' && diagnosticReport && (
                <div className="space-y-5">
                  {/* Top Copy Banner */}
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div>
                      <h4 className="font-bold text-amber-900 text-xs flex items-center gap-1.5">
                        <Bug className="w-4 h-4 text-amber-600" />
                        Developer Diagnostic Payload Ready
                      </h4>
                      <p className="text-[11px] text-amber-700 mt-0.5">
                        Click below to copy the complete diagnostic report JSON to your clipboard so you can send it back to the developer assistant!
                      </p>
                    </div>

                    <button
                      onClick={copyDiagnosticToClipboard}
                      className="inline-flex items-center space-x-2 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-lg transition shadow-sm shrink-0"
                    >
                      {copiedDiagnostic ? (
                        <>
                          <Check className="w-4 h-4 text-white" />
                          <span>Copied Report!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4 text-white" />
                          <span>Copy Diagnostic Report JSON</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Stats Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="bg-slate-50 border border-slate-200 p-3 rounded-lg">
                      <span className="text-slate-400 block text-[10px] font-bold uppercase">File Info</span>
                      <span className="font-semibold text-slate-800 truncate block">{diagnosticReport.filename}</span>
                      <span className="text-[10px] text-slate-500">{(diagnosticReport.fileSizeBytes / 1024).toFixed(1)} KB</span>
                    </div>

                    <div className="bg-slate-50 border border-slate-200 p-3 rounded-lg">
                      <span className="text-slate-400 block text-[10px] font-bold uppercase">Extracted Text</span>
                      <span className="font-semibold text-slate-800 block">{diagnosticReport.rawTextLength} chars</span>
                      <span className="text-[10px] text-slate-500">Raw DOCX Stream</span>
                    </div>

                    <div className="bg-slate-50 border border-slate-200 p-3 rounded-lg">
                      <span className="text-slate-400 block text-[10px] font-bold uppercase">Extracted HTML</span>
                      <span className="font-semibold text-slate-800 block">{diagnosticReport.rawHtmlLength} chars</span>
                      <span className="text-[10px] text-slate-500">Mammoth DOM</span>
                    </div>

                    <div className="bg-slate-50 border border-slate-200 p-3 rounded-lg">
                      <span className="text-slate-400 block text-[10px] font-bold uppercase">Math Cards</span>
                      <span className="font-bold text-indigo-600 block">{diagnosticReport.convertedMathCardsCount} Cards</span>
                      <span className="text-[10px] text-slate-500">TeX Converted</span>
                    </div>
                  </div>

                  {/* Raw Text Snippet */}
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                      <span>1. Raw DOCX Text Snippet (First 3000 chars)</span>
                      <span className="text-[10px] text-slate-400 font-mono">{diagnosticReport.rawTextLength} total</span>
                    </label>
                    <pre className="p-3 bg-slate-900 text-slate-200 rounded-lg text-[11px] font-mono max-h-40 overflow-y-auto whitespace-pre-wrap leading-relaxed border border-slate-800">
                      {diagnosticReport.rawTextSnippet || '(No text extracted)'}
                    </pre>
                  </div>

                  {/* Raw HTML Snippet */}
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                      <span>2. Raw DOCX HTML Snippet (First 3000 chars)</span>
                      <span className="text-[10px] text-slate-400 font-mono">{diagnosticReport.rawHtmlLength} total</span>
                    </label>
                    <pre className="p-3 bg-slate-900 text-slate-200 rounded-lg text-[11px] font-mono max-h-40 overflow-y-auto whitespace-pre-wrap leading-relaxed border border-slate-800">
                      {diagnosticReport.rawHtmlSnippet || '(No HTML extracted)'}
                    </pre>
                  </div>

                  {/* Preprocessed Snippet */}
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700">3. Rules Engine Output (Preprocessed)</label>
                    <pre className="p-3 bg-slate-900 text-blue-300 rounded-lg text-[11px] font-mono max-h-40 overflow-y-auto whitespace-pre-wrap leading-relaxed border border-slate-800">
                      {diagnosticReport.preprocessedSnippet || '(No preprocessed output)'}
                    </pre>
                  </div>

                  {/* Server Educator output */}
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700">4. Final Educator .txt Output (Server Response)</label>
                    <pre className="p-3 bg-slate-900 text-emerald-300 rounded-lg text-[11px] font-mono max-h-48 overflow-y-auto whitespace-pre-wrap leading-relaxed border border-slate-800">
                      {diagnosticReport.serverResponseEducatorTxt || '(No server response text)'}
                    </pre>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="bg-slate-50 px-6 py-3 border-t border-slate-200 flex justify-between items-center text-xs text-slate-500">
              <span className="flex items-center gap-1">
                <Info className="w-3.5 h-3.5 text-slate-400" />
                Rulebook Version: FLVS Educator 2026.1
              </span>
              <div className="flex items-center space-x-2">
                {diagnosticReport && activeModalTab === 'diagnostic' && (
                  <button
                    onClick={copyDiagnosticToClipboard}
                    className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg transition flex items-center space-x-1.5"
                  >
                    {copiedDiagnostic ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedDiagnostic ? 'Copied!' : 'Copy Diagnostic Report'}</span>
                  </button>
                )}
                <button
                  onClick={() => setShowAuditModal(false)}
                  className="px-4 py-1.5 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-lg transition"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
