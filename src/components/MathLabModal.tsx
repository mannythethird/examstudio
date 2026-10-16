import React, { useState, useEffect, useRef } from 'react';
import { X, Calculator, Sparkles, Download, Check } from 'lucide-react';
import { processRawMathInput } from '../utils/mathParser';

interface TargetContext {
  qNum?: string | number;
  field?: string;
  autoSuffix?: string;
  description?: string;
}

interface EditingData {
  mathId: string;
  rawInput: string;
  filename: string;
  altText?: string;
}

interface MathLabModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInsertHtml: (html: string, cleanFilename?: string, editingData?: EditingData | null) => void;
  targetContext?: TargetContext | null;
  coursePrefix?: string;
  editingData?: EditingData | null;
}

export const MathLabModal: React.FC<MathLabModalProps> = ({
  isOpen,
  onClose,
  onInsertHtml,
  targetContext,
  coursePrefix = 'ap_stats_',
  editingData = null,
}) => {
  const [rawInput, setRawInput] = useState<string>('');
  const [altText, setAltText] = useState<string>('');
  const [isAltCustomized, setIsAltCustomized] = useState<boolean>(false);
  const [prefix, setPrefix] = useState<string>(coursePrefix);
  const [filename, setFilename] = useState<string>('');
  const previewRef = useRef<HTMLDivElement>(null);
  const [eqCounter, setEqCounter] = useState<number>(1);
  const [appendIndex, setAppendIndex] = useState<boolean>(true);
  const [itemIndex, setItemIndex] = useState<number>(1);

  // Sync prefix state with coursePrefix prop when changed
  useEffect(() => {
    if (coursePrefix) {
      setPrefix(coursePrefix);
    }
  }, [coursePrefix]);

  // Auto-generate filename or populate editing filename when opened
  useEffect(() => {
    if (isOpen) {
      if (editingData) {
        const initialRaw = editingData.rawInput || '';
        const initialAlt = editingData.altText !== undefined ? editingData.altText : initialRaw;
        setRawInput(initialRaw);
        setAltText(initialAlt);
        setIsAltCustomized(Boolean(editingData.altText && editingData.altText !== initialRaw));
        setFilename(editingData.filename || '');
      } else {
        setRawInput('');
        setAltText('');
        setIsAltCustomized(false);
        const activePrefix = prefix || coursePrefix || '';
        if (targetContext?.autoSuffix) {
          if (appendIndex) {
            setFilename(`${activePrefix}${targetContext.autoSuffix}_${itemIndex}`);
          } else {
            setFilename(`${activePrefix}${targetContext.autoSuffix}`);
          }
        } else {
          setFilename(`${activePrefix}eq_${itemIndex}`);
        }
      }
    }
  }, [isOpen, editingData]);

  useEffect(() => {
    if (!isOpen || !previewRef.current) return;

    if (!rawInput.trim()) {
      previewRef.current.innerHTML = '<span class="text-xs text-slate-400 italic">Formatted equations will render live here...</span>';
      return;
    }

    const html = processRawMathInput(rawInput);
    previewRef.current.innerHTML = `<div className="w-full flex items-center justify-center">${html}</div>`;

    const timer = setTimeout(() => {
      if (previewRef.current && (window as any).MathJax) {
        try {
          (window as any).MathJax.typesetClear([previewRef.current]);
          (window as any).MathJax.typesetPromise([previewRef.current]).catch((err: any) =>
            console.error('MathJax typeset error:', err)
          );
        } catch (e) {
          console.error(e);
        }
      }
    }, 50);

    return () => clearTimeout(timer);
  }, [rawInput, isOpen]);

  if (!isOpen) return null;

  const handleInsert = async () => {
    if (!rawInput.trim()) {
      alert('Please enter a math equation first.');
      return;
    }

    // Ensure MathJax has typeset previewRef
    if (previewRef.current && (window as any).MathJax) {
      try {
        (window as any).MathJax.typesetClear([previewRef.current]);
        await (window as any).MathJax.typesetPromise([previewRef.current]);
      } catch (e) {
        console.error('Typeset on insert error:', e);
      }
    }

    let svgElement = previewRef.current?.querySelector('svg');
    let mjxContainer = previewRef.current?.querySelector('mjx-container');

    let outerHTML = '';
    if (svgElement) {
      const clone = svgElement.cloneNode(true) as SVGElement;
      clone.style.margin = '0';
      clone.style.verticalAlign = 'middle';
      clone.style.display = 'inline-block';
      if (!clone.getAttribute('xmlns')) {
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      }
      outerHTML = clone.outerHTML;
    } else if (mjxContainer) {
      const clone = mjxContainer.cloneNode(true) as HTMLElement;
      clone.style.margin = '0';
      clone.style.display = 'inline-block';
      outerHTML = clone.outerHTML;
    } else {
      // Clean SVG fallback representation if MathJax output is pending or unavailable
      const cleanRaw = rawInput.trim();
      const escapedText = cleanRaw
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
      const textWidth = Math.max(100, Math.min(500, cleanRaw.length * 9 + 30));
      outerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${textWidth} 32" width="${textWidth}" height="28" style="vertical-align: middle; display: inline-block;"><rect width="100%" height="100%" fill="#f8fafc" rx="4" stroke="#cbd5e1" stroke-width="1"/><text x="50%" y="50%" dominant-baseline="central" text-anchor="middle" font-family="monospace, serif" font-size="13" font-weight="bold" fill="#0f172a">${escapedText}</text></svg>`;
    }

    const cleanFilename = filename.trim() || `eq_${itemIndex}`;
    const encodedRaw = encodeURIComponent(rawInput);
    const finalAlt = altText.trim() || rawInput.trim();
    const encodedAlt = encodeURIComponent(finalAlt);
    const mathId = editingData?.mathId || 'm_' + Math.random().toString(36).substring(2, 9);

    const cardHtml = `<span class="math-card inline-flex items-center bg-white border border-slate-300 rounded-md p-1.5 mx-1 align-middle shadow-2xs select-none cursor-pointer hover:border-indigo-500 hover:bg-indigo-50/40 transition" contenteditable="false" data-math-id="${mathId}" data-filename="${cleanFilename}" data-math-raw="${encodedRaw}" data-alt="${encodedAlt}" title="Click to edit equation">${outerHTML}</span>&nbsp;`;

    onInsertHtml(cardHtml, cleanFilename, editingData);

    if (!editingData) {
      setItemIndex((prev) => prev + 1);
      setEqCounter((prev) => prev + 1);
    }
    onClose();
  };

  const handleRawInputChange = (newVal: string) => {
    setRawInput(newVal);
    if (!isAltCustomized) {
      setAltText(newVal);
    }
  };

  const handleAltTextChange = (newVal: string) => {
    setAltText(newVal);
    setIsAltCustomized(true);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-2xl w-full p-6 space-y-5 animate-in fade-in zoom-in duration-200">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center space-x-2">
            <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold">
              ∑
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {editingData ? 'Edit CB-Ready MathJax' : 'Insert CB-Ready MathJax'}
              </h3>
              <p className="text-xs text-slate-500">
                Enter equations using College Board shorthand macros or TeX notation.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="block text-xs font-bold text-slate-700">
              Math Equation Input (LaTeX / Shorthand)
            </label>
            <span className="text-[11px] text-slate-400 font-medium">
              Supports <code className="bg-slate-100 px-1 py-0.5 rounded text-slate-700">sqrt(x)</code>,{' '}
              <code className="bg-slate-100 px-1 py-0.5 rounded text-slate-700">[[a,b;c,d]]</code>, matrices, fractions
            </span>
          </div>
          <textarea
            value={rawInput}
            onChange={(e) => handleRawInputChange(e.target.value)}
            placeholder="e.g. 2x^2 + sqrt(16) / 4 = 10 | Equation 1"
            rows={3}
            className="w-full p-3 font-mono text-xs bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white transition"
          />
        </div>

        {/* Alt Tag Box */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="block text-xs font-bold text-slate-700">
              Alt Tag (Accessibility / Descriptive Text)
            </label>
            {isAltCustomized ? (
              <button
                type="button"
                onClick={() => {
                  setIsAltCustomized(false);
                  setAltText(rawInput);
                }}
                className="text-[11px] text-indigo-600 hover:text-indigo-800 font-semibold underline"
              >
                Reset to equation text
              </button>
            ) : (
              <span className="text-[11px] text-slate-400 font-medium">
                Auto-syncs with equation input
              </span>
            )}
          </div>
          <input
            type="text"
            value={altText}
            onChange={(e) => handleAltTextChange(e.target.value)}
            placeholder="e.g. 2 squared or two x squared plus 3 over 4"
            className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white transition font-sans"
          />
          <p className="mt-1 text-[11px] text-slate-500">
            Customize the description used in the <code className="bg-slate-100 px-1 py-0.5 rounded text-slate-700">alt="..."</code> attribute when exported to HTML.
          </p>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">Live Rendered Preview</label>
          <div
            ref={previewRef}
            className="min-h-[100px] p-4 bg-slate-100 border-2 border-dashed border-slate-300 rounded-xl flex items-center justify-center text-slate-800 font-medium overflow-x-auto text-center"
          >
            <span className="text-xs text-slate-400 italic">
              Formatted equations will render live here...
            </span>
          </div>
        </div>

        {/* Target Box Context Badge */}
        {targetContext && (
          <div className="p-2.5 bg-blue-50 border border-blue-200 rounded-xl flex items-center justify-between text-xs text-blue-900">
            <span className="font-semibold">
              🎯 Target Context Detected: <strong className="font-extrabold">{targetContext.description}</strong>
            </span>
            <span className="px-2 py-0.5 bg-blue-100 text-blue-800 rounded font-mono font-bold text-[11px]">
              {filename}
            </span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between pt-2 border-t border-slate-200 gap-3">
          <div className="flex items-center space-x-2 flex-wrap gap-y-2">
            <div className="flex items-center space-x-1">
              <span className="text-xs font-semibold text-slate-600">Prefix:</span>
              <input
                type="text"
                value={prefix}
                onChange={(e) => setPrefix(e.target.value)}
                placeholder="e.g. ap_stats_"
                className="px-2 py-1 text-xs border border-slate-300 rounded-md w-24 focus:outline-none focus:ring-1 focus:ring-indigo-500 font-mono"
              />
            </div>

            <div className="flex items-center space-x-1">
              <span className="text-xs font-semibold text-slate-600">Filename:</span>
              <input
                type="text"
                value={filename}
                onChange={(e) => setFilename(e.target.value)}
                className="px-2 py-1 text-xs border border-slate-300 rounded-md w-48 focus:outline-none focus:ring-1 focus:ring-indigo-500 font-mono"
              />
            </div>

            <label className="flex items-center space-x-1 text-xs text-slate-600 select-none cursor-pointer">
              <input
                type="checkbox"
                checked={appendIndex}
                onChange={(e) => setAppendIndex(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>Append Index</span>
            </label>

            {appendIndex && (
              <div className="flex items-center space-x-1">
                <span className="text-xs text-slate-500 font-medium">Idx:</span>
                <input
                  type="number"
                  min={1}
                  value={itemIndex}
                  onChange={(e) => setItemIndex(Math.max(1, parseInt(e.target.value) || 1))}
                  className="px-1.5 py-0.5 text-xs border border-slate-300 rounded w-12 text-center font-mono"
                />
              </div>
            )}
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 border border-slate-300 rounded-lg transition"
            >
              Cancel
            </button>
            <button
              onClick={handleInsert}
              className="px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm transition inline-flex items-center space-x-1"
            >
              <Check className="w-4 h-4" />
              <span>{editingData ? 'Edit SVG' : 'Insert SVG'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
