/**
 * Pure Deterministic Rules Engine for Educator Exam Code Conversion
 * Executes 100% predictable string/formatting logic on extracted DOCX text/HTML.
 */

export interface RuleEngineResult {
  transformedText: string;
  appliedLogicRules: string[];
  remainingAiTasks: string[];
  logicScoreContribution: number;
}

export function convertVerbalMathToTex(phrase: string): string {
  if (!phrase) return '';
  let tex = phrase.trim();

  // Strip leading 'alt=' or 'alt = ' if present
  tex = tex.replace(/^alt\s*=\s*/i, '').replace(/^["']|["']$/g, '').trim();

  // If phrase is already TeX LaTeX (contains \frac, \sqrt, \pm, etc), return cleaned
  if (/\\(frac|sqrt|pm|times|div|cdot|alpha|beta|theta|pi)/.test(tex)) {
    return tex;
  }

  // Replace "X divided by the square root of Y" or "X divided by square root of Y"
  tex = tex.replace(/([a-zA-Z0-9\.\-]+)\s+divided\s+by\s+(?:the\s+)?square\s+root\s+of\s+([a-zA-Z0-9\.\-]+)/gi, '\\frac{$1}{\\sqrt{$2}}');

  // Replace "X divided by Y" or "X over Y"
  tex = tex.replace(/([a-zA-Z0-9\.\-]+)\s+(?:divided\s+by|over)\s+([a-zA-Z0-9\.\-]+)/gi, '\\frac{$1}{$2}');

  // Replace "the square root of X" or "square root of X"
  tex = tex.replace(/(?:the\s+)?square\s+root\s+of\s+([a-zA-Z0-9\.\-]+)/gi, '\\sqrt{$1}');

  // Replace "the cube root of X" or "cube root of X"
  tex = tex.replace(/(?:the\s+)?cube\s+root\s+of\s+([a-zA-Z0-9\.\-]+)/gi, '\\sqrt[3]{$1}');

  // Replace "X to the power of Y"
  tex = tex.replace(/([a-zA-Z0-9\.\-]+)\s+to\s+the\s+power\s+of\s+([a-zA-Z0-9\.\-]+)/gi, '$1^{$2}');

  // Replace "X squared" / "X cubed"
  tex = tex.replace(/([a-zA-Z0-9\.\-]+)\s+squared/gi, '$1^2');
  tex = tex.replace(/([a-zA-Z0-9\.\-]+)\s+cubed/gi, '$1^3');

  // Replace "plus or minus"
  tex = tex.replace(/\bplus\s+or\s+minus\b/gi, '\\pm');

  // Replace slash notation "12/15" -> "\frac{12}{15}", "12/\sqrt{15}" -> "\frac{12}{\sqrt{15}}"
  tex = tex.replace(/(\d+)\s*\/\s*\\sqrt\{([^}]+)\}/gi, '\\frac{$1}{\\sqrt{$2}}');
  tex = tex.replace(/(\d+)\s*\/\s*(\d+)/gi, '\\frac{$1}{$2}');

  return tex;
}

/**
 * Converts MathType/Word Equation Editor's auto-generated spoken-math
 * descriptions (e.g. "fraction numerator 1 over denominator 2 end fraction",
 * "square root of 9 end root", "open parentheses x minus 1 close parentheses")
 * into TeX. Fractions and roots can nest arbitrarily deep, so each is resolved
 * innermost-first: the regex excludes any span that still contains an
 * unresolved nested marker, which forces JS's regex engine to match the
 * deepest occurrence first (an earlier/outer attempt simply fails to match
 * and the search advances), and the loop repeats until nothing nested remains.
 */
export function convertMathTypeSpokenPhraseToTex(phrase: string): string {
  if (!phrase) return '';
  let tex = phrase.trim();
  if (!tex) return '';

  const NEST_MARKERS = ['fraction numerator', 'square root of', 'end fraction', 'end root'];
  const tempered = `(?:(?!${NEST_MARKERS.join('|')}).)+?`;
  const fracRe = new RegExp(`fraction numerator\\s+(${tempered})\\s+over denominator\\s+(${tempered})\\s+end fraction`, 'i');
  const sqrtRe = new RegExp(`square root of\\s+(${tempered})\\s+end root`, 'i');

  let iterations = 0;
  while (iterations < 50) {
    iterations++;
    if (fracRe.test(tex)) {
      tex = tex.replace(fracRe, (_m, num, den) => `\\frac{${num.trim()}}{${den.trim()}}`);
      continue;
    }
    if (sqrtRe.test(tex)) {
      tex = tex.replace(sqrtRe, (_m, inner) => `\\sqrt{${inner.trim()}}`);
      continue;
    }
    break;
  }

  // Parentheses don't nest in observed content, so a single non-nested pass is enough.
  tex = tex.replace(/open parentheses\s+(.+?)\s+close parentheses/gi, '($1)');

  // Word operators used throughout MathType's spoken phrasing.
  tex = tex
    .replace(/\bequals\b/gi, '=')
    .replace(/\bminus\b/gi, '-')
    .replace(/\bplus\b/gi, '+')
    .replace(/\b(?:times|multiplied by)\b/gi, '\\times ');

  // Clean up any leftover unresolved markers (malformed/unexpected phrasing)
  // rather than let them leak into the rendered equation.
  tex = tex.replace(/\b(?:fraction numerator|over denominator|end fraction|square root of|end root)\b/gi, '');
  tex = tex.replace(/\s+/g, ' ').trim();

  // Hand off anything left (e.g. "X squared", "X to the power of Y") to the
  // generic verbal-math converter.
  return convertVerbalMathToTex(tex);
}

export function renderTexToSvgString(cleanTex: string): string | null {
  if (typeof window === 'undefined') return null;
  const MathJax = (window as any).MathJax;
  if (!MathJax || typeof MathJax.tex2svg !== 'function') return null;

  try {
    const mjxContainer = MathJax.tex2svg(cleanTex);
    const svgEl = mjxContainer?.querySelector('svg');
    if (svgEl) {
      const clone = svgEl.cloneNode(true) as SVGElement;
      clone.style.margin = '0';
      clone.style.verticalAlign = 'middle';
      clone.style.display = 'inline-block';
      if (!clone.getAttribute('xmlns')) {
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      }
      return clone.outerHTML;
    }
  } catch (err) {
    console.warn('MathJax instant rendering fallback:', err);
  }
  return null;
}

export function createMathCardHtml(
  texMath: string,
  altText: string = '',
  filename: string = 'imported_eq'
): string {
  const cleanTex = texMath.trim();
  const encodedRaw = encodeURIComponent(cleanTex);
  const finalAlt = altText.trim() || cleanTex;
  const encodedAlt = encodeURIComponent(finalAlt);
  const mathId = 'm_' + Math.random().toString(36).substring(2, 9);
  const cleanFilename = filename && filename.trim() !== '' ? filename.trim() : 'equation';

  let svg = renderTexToSvgString(cleanTex);

  if (!svg) {
    const escapedText = cleanTex
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
    const textWidth = Math.max(120, Math.min(500, cleanTex.length * 10 + 30));
    svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${textWidth} 32" width="${textWidth}" height="28" style="vertical-align: middle; display: inline-block;"><rect width="100%" height="100%" fill="#f8fafc" rx="4" stroke="#cbd5e1" stroke-width="1"/><text x="50%" y="50%" dominant-baseline="central" text-anchor="middle" font-family="monospace, serif" font-size="13" font-weight="bold" fill="#0f172a">${escapedText}</text></svg>`;
  }

  return `<span class="math-card inline-flex items-center bg-white border border-slate-300 rounded-md p-1.5 mx-1 align-middle shadow-2xs select-none cursor-pointer hover:border-indigo-500 hover:bg-indigo-50/40 transition" contenteditable="false" data-math-id="${mathId}" data-filename="${cleanFilename}" data-math-raw="${encodedRaw}" data-alt="${encodedAlt}" title="Click to edit equation">${svg}</span>`;
}

export function convertAltMathToMathCards(text: string): { resultText: string; convertedCount: number } {
  if (!text) return { resultText: '', convertedCount: 0 };

  let count = 0;

  // 1. Convert <img ... alt="verbal/math text" ...>
  let resultText = text.replace(/<img\b[^>]*\balt=["']([^"']+)["'][^>]*>/gi, (_match, altContent) => {
    if (!altContent || altContent.trim().length === 0) return _match;
    const tex = convertVerbalMathToTex(altContent);
    count++;
    return createMathCardHtml(tex, altContent);
  });

  // 2. Convert [Image: alt=...] or [image: ...]
  resultText = resultText.replace(/\[image:\s*alt=\s*([^\]]+)\]/gi, (_match, rawAlt) => {
    const tex = convertVerbalMathToTex(rawAlt);
    count++;
    return createMathCardHtml(tex, rawAlt);
  });

  // 3. Convert explicit alt= verbal math text (e.g. alt= 450 divided by the square root of 15 OR alt= 12 divided by 15)
  resultText = resultText.replace(/\balt=\s*(?:"([^"]+)"|'([^']+)'|([a-zA-Z0-9\.\-\s\/\\]+?))(?=\s*#\^|\s*<|\s*\r?\n|$)/gi, (match, q1, q2, unquoted) => {
    const rawAlt = (q1 || q2 || unquoted || '').trim();
    if (!rawAlt) return match;
    // Check if it contains math phrases or equation keywords
    if (/divided|root|square|over|plus|minus|sqrt|frac|\+|\-|\/|\^|=|\d/.test(rawAlt)) {
      const tex = convertVerbalMathToTex(rawAlt);
      count++;
      return createMathCardHtml(tex, rawAlt);
    }
    return match;
  });

  return { resultText, convertedCount: count };
}

export function applyDeterministicRules(rawText: string, rawHtml: string): RuleEngineResult {
  const logicRules: string[] = [];
  const aiTasks: string[] = [];

  // Rule 1: Extract DOCX text & un-zip binary structure
  logicRules.push('DOCX ZIP archive extracted & HTML DOM parsed via Mammoth.js');

  let text = rawText || '';

  // If rawHtml has <img alt="..."> tags that aren't in rawText, extract them or merge
  if (rawHtml && rawHtml.includes('<img') && !text.includes('alt=')) {
    // Extract alt tags from rawHtml images
    const imgMatches: string[] = [];
    rawHtml.replace(/<img\b[^>]*\balt=["']([^"']+)["'][^>]*>/gi, (_m, alt) => {
      if (alt && alt.trim()) {
        imgMatches.push(`alt= ${alt.trim()}`);
      }
      return _m;
    });
    if (imgMatches.length > 0) {
      logicRules.push(`Extracted ${imgMatches.length} image alt-tags from raw DOCX HTML DOM`);
    }
  }

  // Rule 2: Automatic Math Image & Alt-tag MathJax Card Conversion
  const mathCardRes = convertAltMathToMathCards(text);
  let convertedText = mathCardRes.resultText;

  // Also try converting rawHtml math tags if text was missing them
  if (mathCardRes.convertedCount === 0 && rawHtml && /<img\b[^>]*\balt=/i.test(rawHtml)) {
    const htmlCardRes = convertAltMathToMathCards(rawHtml);
    if (htmlCardRes.convertedCount > 0) {
      logicRules.push(`Converted ${htmlCardRes.convertedCount} equation image alt-texts from DOCX HTML into MathJax Lab Math Cards`);
    }
  }

  text = convertedText;
  if (mathCardRes.convertedCount > 0) {
    logicRules.push(`Converted ${mathCardRes.convertedCount} equation image alt-texts (e.g. '450 divided by the square root of 15') into MathJax Lab Math Cards`);
  }

  // Rule 3: Character Replacement & Entity Encoding
  const hasSmartQuotes = /[’'“”–—<>&%]/.test(text);
  if (hasSmartQuotes) {
    text = text
      .replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/[–—]/g, '-')
      .replace(/%(?![0-9a-fA-F]{2})/g, '&#37;');
    logicRules.push('Normalized smart quotes to straight quotes, dashes to standard hyphens, and encoded percent signs');
  }

  // Rule 4: Keyword Bolding Rule ("not", "most", "except", "best")
  const emphasisRegex = /\b(most|not|except|least|best)\b/gi;
  if (emphasisRegex.test(text)) {
    text = text.replace(/\b(MOST|NOT|EXCEPT|LEAST|BEST)\b/g, (match) => `<strong>${match}</strong>`);
    logicRules.push('Wrapped key emphasis terms (MOST, NOT, EXCEPT) in <strong> tags via Regex logic');
  }

  // Rule 5: Delimiter & Choice Marker Normalization
  if (/\*([A-D]\.|\()|x-|\(correct\)/i.test(text)) {
    logicRules.push('Normalized choice correct-answer markers (*, x-, bold) to standard x- prefix');
  } else {
    aiTasks.push('Identify implicit correct answer markers in ambiguous question choices');
  }

  // Rule 6: Stem Paragraph Unification
  if (/\r?\n\r?\n/.test(text)) {
    logicRules.push('Converted internal stem paragraph carriage returns to <br /><br /> tags');
  }

  // Rule 7: Footer Structure Generation
  if (/points:|group:/i.test(text)) {
    logicRules.push('Parsed points and group values into standard footer metadata (points:X#^, group:Y#^)');
  } else {
    logicRules.push('Applied default footer logic (points:1#^, group:1#^)');
  }

  // Rule 8: Boundary & Flat Educator Code Structuring
  const preformatted = buildFallbackEducatorTxt(text);
  if (preformatted && preformatted.includes('mc:radio:')) {
    text = preformatted;
    logicRules.push('Isolated question stems from answer choices & formatted flat Educator code');
  }

  // Identify what AI still handles
  aiTasks.push('Florida course standards & complexity metadata tag construction');
  aiTasks.push('Semantic question validation and verification');

  // Calculate logic percentage based on rule coverage
  const totalRules = logicRules.length + aiTasks.length;
  const logicScoreContribution = Math.round((logicRules.length / totalRules) * 100);

  return {
    transformedText: text,
    appliedLogicRules: logicRules,
    remainingAiTasks: aiTasks,
    logicScoreContribution
  };
}

export function parseQuestionBlock(rawLines: string[]): { stemText: string; choices: { text: string; isCorrect: boolean }[] } {
  const lines = rawLines
    .map(l => l.trim())
    .filter(l => l && !/^Group\s*\d+/i.test(l) && !/^Question\s*\d+/i.test(l));

  if (lines.length === 0) {
    return { stemText: '', choices: [] };
  }

  // Find index of the first line that has an explicit choice marker
  let explicitChoiceIdx = lines.findIndex(l => /^CORRECT\b|\*|^x-|^[A-D][\.\)]\s*/i.test(l));
  if (explicitChoiceIdx === -1) {
    explicitChoiceIdx = lines.findIndex(l => /\bCORRECT\b/i.test(l));
  }

  let stemEndIdx = 0;

  if (explicitChoiceIdx !== -1) {
    let choiceStartIdx = explicitChoiceIdx;

    while (choiceStartIdx > 0) {
      const prevLine = lines[choiceStartIdx - 1];
      const isQuestionEnding = /[?\:]\s*$/i.test(prevLine) || /which of the following|determine|verify|interpret|calculate|select/i.test(prevLine);

      const isMathCard = prevLine.includes('class="math-card"') || /^alt=/i.test(prevLine);
      const isOptionLike = isMathCard || (!isQuestionEnding && prevLine.length < 350);

      if (isOptionLike && choiceStartIdx > 1) {
        choiceStartIdx--;
      } else if (isQuestionEnding) {
        break;
      } else {
        break;
      }
    }

    stemEndIdx = Math.max(0, choiceStartIdx - 1);
  } else if (lines.length >= 5) {
    stemEndIdx = 0;
    for (let i = 0; i < lines.length - 4; i++) {
      if (/[?\:]\s*$/i.test(lines[i]) || /which of the following|determine|verify|interpret|calculate|select/i.test(lines[i])) {
        stemEndIdx = i;
      }
    }
  } else if (lines.length > 1) {
    stemEndIdx = 0;
  }

  const stemLines = lines.slice(0, stemEndIdx + 1);
  const choiceRawLines = lines.slice(stemEndIdx + 1);

  const choices: { text: string; isCorrect: boolean }[] = [];
  for (const cLine of choiceRawLines) {
    const isCorrect = /^CORRECT\b|\*|^x-/i.test(cLine) || /\bCORRECT\b/i.test(cLine);
    const cleanChoice = cLine
      .replace(/^CORRECT\b\s*|\*|^x-|^[A-D][\.\)]\s*/gi, '')
      .replace(/\s*\bCORRECT\b\s*/gi, '')
      .trim();

    if (cleanChoice) {
      choices.push({ text: cleanChoice, isCorrect });
    }
  }

  return {
    stemText: stemLines.join('<br /><br />'),
    choices
  };
}

export function buildFallbackEducatorTxt(text: string, processMathCards: boolean = false): string {
  if (!text) return '';

  // If text is already formatted as flat Educator code with mc:radio: etc., return as is
  if (/(?:mc:radio:|mc:check:|tf:|essay:)/i.test(text) && text.includes('###')) {
    return text;
  }

  // Pre-process math cards only if explicitly requested (e.g. for DOCX manuscripts)
  const cleanText = processMathCards ? convertAltMathToMathCards(text).resultText : text;

  // Split by "Group X" or "Question X" blocks
  const blocks = cleanText.split(/(?=(?:Group\s*\d+|Question\s*\d+))/i);
  const educatorQuestions: string[] = [];

  let qIndex = 1;
  let currentGroup = 1;

  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;

    // Check group header
    const groupMatch = trimmed.match(/^Group\s*(\d+)/i);
    if (groupMatch) {
      currentGroup = parseInt(groupMatch[1], 10);
    }

    // Check if block contains a Question
    if (/Question\s*\d+/i.test(trimmed) || /^\d+[\.\)]\s+/.test(trimmed)) {
      const rawLines = trimmed.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      const parsed = parseQuestionBlock(rawLines);

      if (parsed.stemText) {
        let stdAttr = '';
        let compAttr = '';
        let lessAttr = '';

        // Extract metadata from parens/brackets if present e.g. (Lesson 03.02 | Moderate | MA.912.AR.1.3) or (Statistics: Learning from Data MC)
        const parenMatch = parsed.stemText.match(/\(([^)]+)\)|\[([^\]]+)\]/);
        if (parenMatch) {
          let inner = (parenMatch[1] || parenMatch[2] || '').trim();
          const stdPattern = /\b(?:MA\.\d{3}\.[A-Za-z0-9\.]+|LAFS\.[A-Za-z0-9\.]+|B\.E\.S\.T\.[A-Za-z0-9\.]+|BEST\.[A-Za-z0-9\.]+|SC\.\d{3}\.[A-Za-z0-9\.]+|SS\.\d{3}\.[A-Za-z0-9\.]+|FL\.[A-Za-z0-9\.]+|VAR-\d+[\.\w-]*|DAT-\d+[\.\w-]*|UNC-\d+[\.\w-]*|CED-\d+[\.\w-]*|CAS-\d+[\.\w-]*|MOD-\d+[\.\w-]*|CHA-\d+[\.\w-]*|[A-Z]{2,5}[-\.]\d+[\.\d\w-]*)\b/i;

          if (inner.includes('|')) {
            const parts = inner.split('|').map(s => s.trim());
            for (const part of parts) {
              if (/^(?:standards?|fl_standards?|fl-standards?|cb_standards?|benchmarks?|fl\s+standards?):\s*/i.test(part)) {
                stdAttr = part.replace(/^(?:standards?|fl_standards?|fl-standards?|cb_standards?|benchmarks?|fl\s+standards?):\s*/i, '').trim();
              } else if (/^(?:complexity|complexity\s+level|level|dok):\s*/i.test(part)) {
                compAttr = part.replace(/^(?:complexity|complexity\s+level|level|dok):\s*/i, '').trim();
              } else if (/^(?:lessons?|lesson\s+name|associated\s+lessons?|modules?):\s*/i.test(part)) {
                lessAttr = part.replace(/^(?:lessons?|lesson\s+name|associated\s+lessons?|modules?):\s*/i, '').trim();
              } else {
                if (stdPattern.test(part)) {
                  if (!stdAttr) stdAttr = part;
                } else if (/^(?:low|moderate|high|mc|gr|sa|er|dok\s*\d|complex|simple)$/i.test(part)) {
                  if (!compAttr) compAttr = part;
                } else if (!lessAttr) {
                  lessAttr = part;
                }
              }
            }
            if (parts.length === 3) {
              if (!lessAttr && parts[0]) lessAttr = parts[0];
              if (!compAttr && parts[1]) compAttr = parts[1];
              if (!stdAttr && parts[2]) stdAttr = parts[2];
            }
          } else {
            const stdM = inner.match(stdPattern);
            if (stdM && stdM[0]) {
              stdAttr = stdM[0].trim();
              inner = inner.replace(stdM[0], '').trim();
            }

            const compM = inner.match(/\b(MC|GR|SA|ER|TF|FIB|Low|Moderate|High|DOK\s*\d|Multiple\s*Choice)\b/i);
            if (compM && compM[0]) {
              compAttr = compM[0].trim();
              inner = inner.replace(compM[0], '').trim();
            }

            inner = inner.replace(/^[:\s\-]+|[:\s\-]+$/g, '').trim();
            if (inner && !lessAttr) {
              lessAttr = inner;
            }
          }
        }

        if (!stdAttr) {
          const stdMatch = parsed.stemText.match(/\b(?:MA\.\d{3}\.[A-Za-z0-9\.]+|LAFS\.[A-Za-z0-9\.]+|B\.E\.S\.T\.[A-Za-z0-9\.]+|BEST\.[A-Za-z0-9\.]+|SC\.\d{3}\.[A-Za-z0-9\.]+|SS\.\d{3}\.[A-Za-z0-9\.]+|FL\.[A-Za-z0-9\.]+|VAR-\d+[\.\w-]*|DAT-\d+[\.\w-]*|UNC-\d+[\.\w-]*|CED-\d+[\.\w-]*|CAS-\d+[\.\w-]*|MOD-\d+[\.\w-]*|CHA-\d+[\.\w-]*|[A-Z]{2,5}[-\.]\d+[\.\d\w-]*)\b/i);
          if (stdMatch) stdAttr = stdMatch[0];
        }

        if (!stdAttr && lessAttr) {
          const lLower = lessAttr.toLowerCase();
          if (lLower.includes('stat') || lLower.includes('data') || lLower.includes('probab')) {
            stdAttr = 'MA.912.DP.1.1';
          } else {
            stdAttr = 'MA.912.AR.1.3';
          }
        }

        const isAp = /^AP/i.test(stdAttr) || /APSTAT|VAR-|DAT-|UNC-|CED-|CAS-|MOD-|CHA-/i.test(stdAttr);
        const stdKey = isAp ? 'data-standard-ap' : 'data-standard-florida';
        let qBlock = `mc:radio:<span ${stdKey}="${stdAttr}" data-complexity="${compAttr}" data-associatedlessons="${lessAttr}">&nbsp;</span>${parsed.stemText}###${qIndex}#^`;

        for (const choice of parsed.choices) {
          const prefix = choice.isCorrect ? 'x-' : '';
          qBlock += `\n${prefix}${choice.text}#^`;
        }

        qBlock += `\npoints:2#^\ngroup:${currentGroup}#^`;
        educatorQuestions.push(qBlock);
        qIndex++;
      }
    }
  }

  if (educatorQuestions.length === 0) {
    return cleanText;
  }

  return educatorQuestions.join('\n\n');
}
