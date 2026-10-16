/**
 * Deterministic parser for FLVS-style exam manuscript .docx files.
 *
 * These manuscripts follow a fixed layout:
 *   1. A header block (course/module/exam name) - discarded.
 *   2. A "spec table": one row per question GROUP, with columns identifying
 *      the College Board / Florida standard code, complexity, lesson name,
 *      points, and how many question VARIANTS belong to that group.
 *   3. A sequence of "Group N" / "Question M" blocks containing the actual
 *      question stem, optional data table, optional image reference
 *      (Filename:/alt= lines), and either answer choices (mc) or
 *      "Part A/B/C..." prompts (essay).
 *   4. A trailing "-----NOT FOR DEVELOPMENT-----" rubric/answer-key section
 *      that must be discarded entirely.
 *
 * This module converts mammoth's HTML output of such a manuscript directly
 * into the flat "Educator .txt" format used by the rest of the app -
 * no AI call required.
 */

import { convertMathTypeSpokenPhraseToTex, createMathCardHtml } from './docxRulesEngine';

export interface ManuscriptParseResult {
  text: string;
  success: boolean;
  questionCount: number;
  expectedQuestionCount: number;
  warnings: string[];
}

type Block =
  | { type: 'p'; text: string; html: string }
  | { type: 'table'; rows: TableRow[] };

interface TableRow {
  cells: { text: string; html: string; bold: boolean }[];
}

const NOT_FOR_DEV_MARKER = /^-{5,}\s*NOT FOR DEVELOPMENT\s*-{5,}$/i;
// Some manuscripts end with a leftover authoring-template trailer instead of
// (or in addition to) a rubric section - e.g. "To use for a single image:"
// followed by generic "Put name of file in BOX here" / "Choice 1" placeholders.
const TEMPLATE_TRAILER_MARKER = /^to use (?:for a single image|when all answer choices are images):?$/i;

/**
 * Returns the group number a "Group N" marker paragraph declares, or null
 * if the block isn't one. Usually the whole paragraph is just "Group N",
 * but some manuscripts combine it with an explanatory note via a manual
 * line break, e.g. "Group 10 <br />Please use the intro and graph for
 * questions 28 and 29." - detected from the raw html since by the time the
 * paragraph is stripped to plain text that note reads as ordinary trailing
 * words and no longer looks like a marker.
 */
function matchGroupNumber(b: Block): number | null {
  if (b.type !== 'p') return null;
  const text = (b as any).text as string;
  const exact = text.match(/^group\s+(\d+):?$/i);
  if (exact) return parseInt(exact[1], 10);
  const html = (b as any).html as string;
  const withNote = html && html.match(/^group\s+(\d+)\s*(?::|<br\s*\/?>)/i);
  return withNote ? parseInt(withNote[1], 10) : null;
}

function normalizeOutputText(s: string): string {
  return s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    // Skip "%XX" hex pairs - those are URL-encoded data-math-raw/data-alt
    // attribute values on math-cards (encodeURIComponent output), not
    // literal percent signs in prose.
    .replace(/%(?![0-9a-fA-F]{2})/g, '&#37;')
    // Manuscripts style emphasis command words (NOT, MOST, EXCEPT, LEAST,
    // BEST) as shouted all-caps + bold; the published format keeps the
    // bold but drops the shouting.
    .replace(/<strong>(NOT|MOST|EXCEPT|LEAST|BEST)<\/strong>/g, (_m, w) => `<strong>${w.toLowerCase()}</strong>`)
    // Greek letters (sigma, mu, alpha, ...) are published as numeric HTML entities.
    .replace(/[Ͱ-Ͽ]/g, (ch) => `&#${ch.codePointAt(0)};`)
    // Strip empty Word bookmark anchors (<a id="OLE_LINK1"></a>) - invisible cruft.
    .replace(/<a\s+id="[^"]*">\s*<\/a>/gi, '')
    // The published format leaves math comparison operators unescaped.
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"');
}

function htmlToPlainText(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
}

function stripOuterPTag(html: string): string {
  return html.replace(/^<p[^>]*>/i, '').replace(/<\/p>\s*$/i, '').trim();
}

/** Tokenizes mammoth HTML output into a flat sequence of paragraph/table blocks. */
function tokenizeHtml(html: string): Block[] {
  const blocks: Block[] = [];
  const re = /<table\b[\s\S]*?<\/table>|<p\b[^>]*>[\s\S]*?<\/p>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const chunk = m[0];
    if (/^<table/i.test(chunk)) {
      if (isImageReferenceTable(chunk)) {
        const fileCount = (chunk.match(/file\s*name:/gi) || []).length;
        if (fileCount <= 1) {
          // A single-image reference table illustrates the stem (e.g. one
          // density-curve graphic) - not an answer-choice gallery. Flatten
          // to just its Filename:/alt= pair so normal stem-image handling
          // picks it up, without ever emitting the "IMAGE"/"Art Design"
          // caption or the decorative thumbnail row.
          blocks.push(
            ...flattenParagraphs(chunk).filter(
              (b) => b.type === 'p' && (b as any).text && !/^(image|art design)$/i.test((b as any).text)
            )
          );
        } else {
          // Image-based answer choices: one row per choice, alternating a
          // text-metadata row with a decorative thumbnail-only row.
          // Flatten it back into a flat paragraph stream so it can be
          // walked the same way as text choices.
          blocks.push(...flattenParagraphs(chunk));
        }
      } else {
        blocks.push({ type: 'table', rows: parseTableRows(chunk) });
      }
    } else {
      const inner = stripOuterPTag(chunk);
      blocks.push({ type: 'p', text: htmlToPlainText(inner), html: inner });
    }
  }
  return blocks;
}

// Both answer-choice images ("IMAGE" caption) and stem images ("Art Design"
// caption) are laid out in the manuscript as a table: a caption row,
// followed by alternating text-metadata rows (Filename:/Location in
// BOX:/alt=) and decorative embedded-thumbnail rows. Detect either caption
// so the whole table can be flattened back into a plain paragraph stream.
function isImageReferenceTable(tableHtml: string): boolean {
  const firstP = tableHtml.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i);
  if (!firstP) return false;
  return /^(image|art design)$/i.test(htmlToPlainText(firstP[1]));
}

function flattenParagraphs(html: string): Block[] {
  const blocks: Block[] = [];
  const re = /<p\b[^>]*>[\s\S]*?<\/p>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    // Strip embedded thumbnail <img> tags (real inline pictures mammoth
    // embeds as base64 data URIs) - only the textual Filename:/alt=
    // references are used to build the output, never these previews.
    const withoutImg = m[0].replace(/<img\b[^>]*>/gi, '');
    const inner = stripOuterPTag(withoutImg);
    blocks.push({ type: 'p', text: htmlToPlainText(inner), html: inner });
  }
  return blocks;
}

function parseTableRows(tableHtml: string): TableRow[] {
  const rows: TableRow[] = [];
  const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rm: RegExpExecArray | null;
  while ((rm = rowRe.exec(tableHtml))) {
    const cells: TableRow['cells'] = [];
    const cellRe = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let cm: RegExpExecArray | null;
    while ((cm = cellRe.exec(rm[1]))) {
      // A cell can hold more than one <p> (e.g. a list of several College
      // Board codes stacked in one cell) - join those with " | " rather
      // than concatenating them with no separator.
      const paras = cm[1].match(/<p\b[^>]*>[\s\S]*?<\/p>/gi) || [cm[1].trim()];
      const partsHtml = paras.map((p) => {
        let inner = stripOuterPTag(p.trim());
        const boldMatch = inner.match(/^<strong>([\s\S]*)<\/strong>$/i);
        if (boldMatch) inner = boldMatch[1].trim();
        return inner;
      }).filter((t) => htmlToPlainText(t));
      const bold = /^<strong>/i.test(stripOuterPTag(paras[0].trim()));
      const cellInner = partsHtml.join(' | ');
      cells.push({ text: htmlToPlainText(cellInner), html: cellInner, bold });
    }
    rows.push({ cells });
  }
  return rows;
}

function transformTable(rows: TableRow[]): string {
  if (rows.length === 0) return '';

  const colHeader = rows[0].cells.every((c) => c.bold) && rows.slice(1).some((r) => r.cells.length > 0);
  const rowHeader = !colHeader && rows.every((r) => r.cells.length > 0 && r.cells[0].bold);

  const cellHtml = (html: string, tag: 'th' | 'td') =>
    `<${tag}><p style="text-align:center;">${html}</${tag}>`;

  if (colHeader) {
    const head = `<thead><tr>${rows[0].cells.map((c) => cellHtml(c.html, 'th')).join('')}</tr></thead>`;
    const body = rows
      .slice(1)
      .map((r) => `<tr>${r.cells.map((c) => cellHtml(c.html, 'td')).join('')}</tr>`)
      .join('');
    return `<table border="1" cellspacing="0" cellpadding="5">${head}<tbody>${body}</tbody></table>`;
  }

  // Row-header (or fallback default) orientation: no <thead>, first cell of
  // each row rendered as <th>, rest as <td>.
  const body = rows
    .map((r) => {
      const [first, ...rest] = r.cells;
      const firstCell = first ? cellHtml(first.html, rowHeader ? 'th' : 'td') : '';
      return `<tr>${firstCell}${rest.map((c) => cellHtml(c.html, 'td')).join('')}</tr>`;
    })
    .join('');
  return `<table border="1" cellspacing="0" cellpadding="5"><tbody>${body}</tbody></table>`;
}

interface GroupSpec {
  group: number;
  totalInGroup: number;
  points: number;
  complexity: string;
  standard: string;
  lesson: string;
  type: 'mc' | 'essay';
}

function findHeaderIndex(headers: string[], patterns: RegExp[]): number {
  for (const pat of patterns) {
    const idx = headers.findIndex((h) => pat.test(h));
    if (idx !== -1) return idx;
  }
  return -1;
}

/** Parses the spec table (first table block in the doc) into per-group metadata. */
function parseSpecTable(rows: TableRow[]): Map<number, GroupSpec> {
  const specs = new Map<number, GroupSpec>();
  if (rows.length === 0) return specs;

  const headers = rows[0].cells.map((c) => c.text.trim());
  const groupIdx = findHeaderIndex(headers, [/^group\b/i]);
  const totalInGroupIdx = findHeaderIndex(headers, [/total.*group/i]);
  const pointsIdx = findHeaderIndex(headers, [/points\s*per\s*question/i, /^points/i]);
  const complexityIdx = findHeaderIndex(headers, [/complexity/i]);
  const cbIdx = findHeaderIndex(headers, [/college\s*board/i, /learning\s*objective/i]);
  const lessonIdx = findHeaderIndex(headers, [/lesson\s*correlation/i, /^lesson/i]);
  const typeIdx = findHeaderIndex(headers, [/^type/i]);

  if (groupIdx === -1) return specs;

  // Data rows can span multiple physical table rows when a cell (like the
  // College Board code list) wraps onto extra lines with an otherwise-empty
  // "Group" cell - merge any row whose Group cell is blank into the previous one.
  let current: TableRow['cells'] | null = null;
  const merged: TableRow['cells'][] = [];
  for (let i = 1; i < rows.length; i++) {
    const cells = rows[i].cells;
    const groupCellText = cells[groupIdx]?.text.trim() || '';
    if (groupCellText && /^\d+$/.test(groupCellText)) {
      current = cells;
      merged.push(cells);
    } else if (current) {
      // Append any non-empty extra cell text onto the matching column of `current`.
      cells.forEach((c, idx) => {
        if (c.text.trim() && current![idx]) {
          current![idx] = {
            ...current![idx],
            text: `${current![idx].text} | ${c.text.trim()}`.replace(/^ \| /, ''),
          };
        }
      });
    }
  }

  for (const cells of merged) {
    const groupNum = parseInt(cells[groupIdx]?.text.trim() || '', 10);
    if (!groupNum) continue;
    const typeRaw = (typeIdx !== -1 ? cells[typeIdx]?.text.trim() : '') || 'MC';
    specs.set(groupNum, {
      group: groupNum,
      totalInGroup: parseInt(cells[totalInGroupIdx]?.text.trim() || '1', 10) || 1,
      points: parseInt(cells[pointsIdx]?.text.trim() || '2', 10) || 2,
      complexity: (complexityIdx !== -1 ? cells[complexityIdx]?.text.trim() : '') || '',
      standard: ((cbIdx !== -1 ? cells[cbIdx]?.text.trim() : '') || '').replace(/\.\s+/g, '.'),
      lesson: (lessonIdx !== -1 ? cells[lessonIdx]?.text.trim() : '') || '',
      type: /essay/i.test(typeRaw) ? 'essay' : 'mc',
    });
  }

  return specs;
}

function metaSpan(spec: GroupSpec): string {
  const complexityLabel = spec.complexity ? ` ${spec.complexity}` : '';
  return `<span data-standard-ap="${spec.standard}" data-complexity="${spec.complexity}" data-associatedlessons="${spec.lesson}">(${spec.lesson}${complexityLabel})</span>`;
}

/** Consumes trailing "Filename:" / "Location in BOX:" / "alt=" blocks describing one image. */
function tryParseImageRef(
  blocks: Block[],
  startIdx: number
): { img: string | null; nextIdx: number } {
  let i = startIdx;
  // Skip an "Art Design" editorial-note paragraph if present.
  if (blocks[i]?.type === 'p' && /^art design$/i.test((blocks[i] as any).text)) i++;

  const filenameBlock = blocks[i];
  if (
    !filenameBlock ||
    filenameBlock.type !== 'p' ||
    !/^file\s*name:/i.test(filenameBlock.text)
  ) {
    return { img: null, nextIdx: startIdx };
  }
  const filename = filenameBlock.text.replace(/^file\s*name:\s*/i, '').trim();
  i++;

  // Skip a "Location in BOX: ..." paragraph if present.
  if (blocks[i]?.type === 'p' && /^location in box:/i.test((blocks[i] as any).text)) i++;

  const altBlock = blocks[i];
  let alt = '';
  if (altBlock && altBlock.type === 'p' && /^alt\s*=/i.test(altBlock.text)) {
    alt = altBlock.text.replace(/^alt\s*=\s*/i, '').trim();
    i++;
  }

  return { img: `${filename}::${alt}`, nextIdx: i };
}

function buildImgTag(imgRef: string, repoFolder: string, width: number): string {
  const [filename, alt] = imgRef.split('::');
  const safeAlt = alt.replace(/'/g, '&#39;');
  return `<img src="//cdn.flvs.net/assessment_images/${repoFolder}/${filename}" width="${width}" alt='${safeAlt}' />`;
}

/**
 * Word's MathType/Equation Editor produces an <img> whose alt attribute
 * carries a JSON blob with the equation's MathML (marked "MathType Legacy").
 * The human-readable description sits either right in that same alt
 * attribute ('Title: <description> - Description: {"mathml":...}') or as
 * literal text immediately following the <img> in the same paragraph
 * ('alt=<description>'). Returns the description plus the exact span of
 * `html` (starting at the <img>) that represents this one equation, so the
 * caller can splice a math-card in its place.
 */
function extractMathTypeEquation(
  html: string,
  fromIndex: number
): { description: string; matchStart: number; matchEnd: number } | null {
  const imgRe = /<img\b[^>]*\balt="([^"]*)"[^>]*\/?>/i;
  const rest = html.slice(fromIndex);
  const m = rest.match(imgRe);
  if (!m || m.index === undefined) return null;

  const altVal = decodeEntities(m[1]);
  if (!/mathml/i.test(altVal)) return null;

  const matchStart = fromIndex + m.index;
  const imgEnd = matchStart + m[0].length;

  const titleMatch = altVal.match(/^title:\s*(.+?)\s*-\s*description:/i);
  if (titleMatch) {
    return { description: titleMatch[1].trim(), matchStart, matchEnd: imgEnd };
  }

  const after = html.slice(imgEnd);
  const trailingAlt = after.match(/^\s*alt\s*=\s*([^<]*)/i);
  if (trailingAlt) {
    return { description: trailingAlt[1].trim(), matchStart, matchEnd: imgEnd + trailingAlt[0].length };
  }

  return { description: '', matchStart, matchEnd: imgEnd };
}

/**
 * Replaces every MathType-embedded equation image within `html` with an
 * editable .math-card element (the same format the app's "MathJax Lab"
 * modal produces), converting the equation's spoken-math description to
 * TeX so it renders as a real equation rather than leaking a raw <img>
 * with a JSON-blob alt attribute.
 */
function replaceMathTypeImagesWithMathCards(
  html: string,
  filenameBase: string,
  startCount: number
): { html: string; count: number } {
  if (!/mathml/i.test(html)) return { html, count: startCount };

  let result = '';
  let cursor = 0;
  let count = startCount;

  while (cursor < html.length) {
    const found = extractMathTypeEquation(html, cursor);
    if (!found) {
      result += html.slice(cursor);
      break;
    }
    count++;
    const filename = count === 1 ? `${filenameBase}_flvs.svg` : `${filenameBase}_${count}_flvs.svg`;
    const tex = convertMathTypeSpokenPhraseToTex(found.description);
    const cardHtml = createMathCardHtml(tex, found.description, filename);

    result += html.slice(cursor, found.matchStart) + cardHtml;
    cursor = found.matchEnd;
  }

  return { html: result, count };
}

/** Parses one "Question N" worth of blocks into stem HTML + choices (mc) or parts (essay). */
function parseQuestion(
  blocks: Block[],
  spec: GroupSpec,
  repoFolder: string,
  examCode: string,
  qNum: number
): { stemHtml: string; choices: string[] } | null {
  const stemParts: string[] = [];
  let i = 0;
  let stemEqCount = 0;
  const stemFilenameBase = `apstats_${examCode}_q${qNum}_stem`;
  const pushStemHtml = (html: string) => {
    const replaced = replaceMathTypeImagesWithMathCards(html, stemFilenameBase, stemEqCount);
    stemEqCount = replaced.count;
    stemParts.push(replaced.html);
  };

  if (spec.type === 'essay') {
    // Everything is stem content: narrative paragraphs, an optional image, then Part A/B/C...
    while (i < blocks.length) {
      const b = blocks[i];
      if (b.type === 'table') {
        stemParts.push(transformTable(b.rows));
        i++;
        continue;
      }
      if (/^art design$/i.test(b.text) || /^file\s*name:/i.test(b.text)) {
        const { img, nextIdx } = tryParseImageRef(blocks, i);
        if (img) {
          stemParts.push(buildImgTag(img, repoFolder, 600));
          i = nextIdx;
          continue;
        }
      }
      if (b.text) pushStemHtml(b.html);
      i++;
    }
    return { stemHtml: stemParts.join('<br /><br />'), choices: [] };
  }

  // mc:radio - walk forward collecting stem content until we detect the choice region.
  const choiceBlocks: Block[] = [];
  while (i < blocks.length) {
    const b = blocks[i];

    if (b.type === 'p' && /^(image|art design)$/i.test(b.text)) {
      // Image-based answer choices: an "IMAGE"/"Art Design" caption, then
      // per-choice [CORRECT]? Filename:/alt= blocks. Some manuscripts
      // interleave boilerplate instructions ("Insert the following images
      // as answer choices", "Put x- next to the correct answer choice")
      // and a "Choice N" (optionally "x- CORRECT Choice N") label before
      // each image - skip all of that noise, picking up a CORRECT flag
      // from either a lone "CORRECT" marker or a label line containing it.
      i++;
      while (i < blocks.length) {
        let correct = false;
        while (i < blocks.length) {
          const nb = blocks[i];
          if (nb.type !== 'p') break;
          const t = (nb as any).text as string;
          if (!t) { i++; continue; }
          if (/^correct$/i.test(t)) { correct = true; i++; continue; }
          if (/^insert the following images/i.test(t)) { i++; continue; }
          if (/^put\s+x-?\s*next to/i.test(t)) { i++; continue; }
          if (/^(?:x-\s*)?(?:correct\s*)?choice\s*\d+\b/i.test(t)) {
            if (/\bcorrect\b/i.test(t)) correct = true;
            i++;
            continue;
          }
          break;
        }
        const cb = blocks[i];
        if (!cb) break;
        if (cb.type !== 'p') { i++; continue; }
        const { img, nextIdx } = tryParseImageRef(blocks, i);
        if (!img) break;
        choiceBlocks.push({ type: 'p', text: correct ? `CORRECT::${img}` : img, html: '' });
        i = nextIdx;
      }
      break;
    }

    // Remaining blocks (after the current point) that look like plain-text
    // answer choices: the last 4 paragraph blocks before end-of-question.
    // Skip this when a table still lies ahead - it needs to be evaluated on
    // its own (as stem content, or as table-shaped answer choices) first.
    const restFromHere = blocks.slice(i);
    const remaining = restFromHere.filter((x) => x.type === 'p' && (x as any).text);
    if (remaining.length <= 4 && remaining.length > 0 && !restFromHere.some((x) => x.type === 'table')) {
      choiceBlocks.push(...blocks.slice(i));
      break;
    }

    if (b.type === 'table') {
      // Some questions use whole data tables as the answer choices (e.g.
      // "which of the following tables..."), with a "CORRECT" paragraph
      // marking whichever table follows it. Recognize this when every
      // remaining block to the end of the question is either a table or a
      // lone "CORRECT" marker - otherwise this table is stem content.
      const rest = blocks.slice(i);
      const isTableChoiceRegion =
        rest.filter((x) => x.type === 'table').length >= 2 &&
        rest.every((x) => x.type === 'table' || (x.type === 'p' && /^correct$/i.test((x as any).text)));
      if (isTableChoiceRegion) {
        let j = i;
        while (j < blocks.length) {
          let correct = false;
          if (blocks[j].type === 'p' && /^correct$/i.test((blocks[j] as any).text)) {
            correct = true;
            j++;
          }
          if (blocks[j] && blocks[j].type === 'table') {
            const tableHtml = transformTable((blocks[j] as any).rows);
            choiceBlocks.push({ type: 'p', text: (correct ? 'TABLE_CORRECT::' : 'TABLE::') + j, html: tableHtml });
            j++;
          } else {
            break;
          }
        }
        i = j;
        break;
      }
      stemParts.push(transformTable(b.rows));
    } else if (/^file\s*name:/i.test(b.text) || /^art design$/i.test(b.text)) {
      const { img, nextIdx } = tryParseImageRef(blocks, i);
      if (img) {
        stemParts.push(buildImgTag(img, repoFolder, 600));
        i = nextIdx;
        continue;
      } else if (b.text) {
        pushStemHtml(b.html);
      }
    } else if (b.text) {
      pushStemHtml(b.html);
    }
    i++;
  }

  const choices: string[] = [];
  let mathTypeLetterIdx = 0;
  for (const cb of choiceBlocks) {
    if (cb.type !== 'p') continue;
    const raw = (cb as any).text as string;
    const mathTypeEq = /mathml/i.test((cb as any).html) ? extractMathTypeEquation((cb as any).html, 0) : null;
    if (raw.startsWith('TABLE_CORRECT::')) {
      choices.push('x-' + (cb as any).html);
    } else if (raw.startsWith('TABLE::')) {
      choices.push((cb as any).html);
    } else if (raw.includes('::') && !raw.startsWith('CORRECT::')) {
      // pre-tagged image ref (from image-choice branch)
      choices.push(buildImgTag(raw, repoFolder, 350));
    } else if (raw.startsWith('CORRECT::')) {
      choices.push('x-' + buildImgTag(raw.replace('CORRECT::', ''), repoFolder, 350));
    } else if (mathTypeEq) {
      // MathType-embedded equation used as an answer-choice - turn it into
      // an editable math-card (MathJax Lab) instead of a plain image, with
      // a filename synthesized from the exam code + question + choice letter.
      const letter = String.fromCharCode(97 + mathTypeLetterIdx);
      mathTypeLetterIdx++;
      const filename = `apstats_${examCode}_q${qNum}_${letter}_flvs.svg`;
      const isCorrect = /^CORRECT\b/i.test(raw);
      const tex = convertMathTypeSpokenPhraseToTex(mathTypeEq.description);
      const cardHtml = createMathCardHtml(tex, mathTypeEq.description, filename);
      choices.push((isCorrect ? 'x-' : '') + cardHtml);
    } else {
      const isCorrect = /^CORRECT\b/i.test(raw);
      const text = (cb as any).html.replace(/^CORRECT\s*/i, '').trim();
      choices.push((isCorrect ? 'x-' : '') + text);
    }
  }

  return { stemHtml: stemParts.join('<br /><br />'), choices };
}

export function convertManuscriptHtmlToEducatorTxt(
  html: string,
  repoFolder: string = 'educator_apstats_v27'
): ManuscriptParseResult {
  const warnings: string[] = [];
  const blocks = tokenizeHtml(html);

  // Capture the exam code (e.g. "04.07" -> "04_07") used to synthesize
  // filenames for answer-choice images that have no explicit Filename:
  // reference (MathType-embedded equation choices).
  let examCode = '';
  for (const b of blocks) {
    if (b.type !== 'p') continue;
    const m = (b as any).text.match(/exam name:\s*(\d{2})\.(\d{2})/i);
    if (m) {
      examCode = `${m[1]}_${m[2]}`;
      break;
    }
  }

  const specTableIdx = blocks.findIndex((b) => b.type === 'table');
  if (specTableIdx === -1) {
    return { text: '', success: false, questionCount: 0, expectedQuestionCount: 0, warnings: ['No spec table found'] };
  }
  const groupSpecs = parseSpecTable((blocks[specTableIdx] as any).rows);
  if (groupSpecs.size === 0) {
    return { text: '', success: false, questionCount: 0, expectedQuestionCount: 0, warnings: ['Spec table did not parse into any groups'] };
  }
  const expectedQuestionCount = Array.from(groupSpecs.values()).reduce((sum, s) => sum + s.totalInGroup, 0);

  // Find start of body: first paragraph matching /^Group\s+\d+$/ AFTER the spec table.
  let bodyStart = -1;
  for (let i = specTableIdx + 1; i < blocks.length; i++) {
    const b = blocks[i];
    if (matchGroupNumber(b) !== null) {
      bodyStart = i;
      break;
    }
  }
  if (bodyStart === -1) {
    return { text: '', success: false, questionCount: 0, expectedQuestionCount, warnings: ['Could not find start of question body ("Group 1")'] };
  }

  // Find end of body: the NOT FOR DEVELOPMENT marker, or end of doc.
  let bodyEnd = blocks.length;
  for (let i = bodyStart; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.type === 'p' && (NOT_FOR_DEV_MARKER.test(b.text) || TEMPLATE_TRAILER_MARKER.test(b.text))) {
      bodyEnd = i;
      break;
    }
  }

  const body = blocks.slice(bodyStart, bodyEnd);

  // Split body into question segments delimited by "Question N" markers,
  // tracking the current "Group N" marker along the way.
  let currentGroup = 0;
  const segments: { group: number; qNum: number; blocks: Block[] }[] = [];
  let i = 0;
  while (i < body.length) {
    const b = body[i];
    const gNum = matchGroupNumber(b);
    if (gNum !== null) {
      currentGroup = gNum;
      i++;
      continue;
    }
    const qMatch = b.type === 'p' && b.text.match(/^question\s+(\d+):?$/i);
    if (qMatch) {
      const qNum = parseInt(qMatch[1], 10);
      i++;
      const start = i;
      while (
        i < body.length &&
        !(body[i].type === 'p' && /^question\s+\d+:?$/i.test((body[i] as any).text)) &&
        matchGroupNumber(body[i]) === null
      ) {
        i++;
      }
      segments.push({ group: currentGroup, qNum, blocks: body.slice(start, i) });
      continue;
    }
    i++;
  }

  // Correct isolated "Question N" mistypes (e.g. "26" typed as "16", with
  // the very next marker correctly resuming at "27") using document order,
  // and stop entirely once numbering drops back and stays down - that's a
  // trailing rubric/answer-key restatement of earlier questions, not new
  // content (manuscripts that lack an explicit boundary marker for it).
  let nextExpected = 1;
  const numberedSegments: typeof segments = [];
  for (let s = 0; s < segments.length; s++) {
    const seg = segments[s];
    if (seg.qNum === nextExpected) {
      numberedSegments.push(seg);
      nextExpected++;
    } else if (seg.qNum > nextExpected) {
      numberedSegments.push(seg);
      nextExpected = seg.qNum + 1;
    } else {
      const next = segments[s + 1];
      if (next && next.qNum === nextExpected + 1) {
        numberedSegments.push({ ...seg, qNum: nextExpected });
        nextExpected++;
      } else {
        warnings.push(`Stopped at Question ${seg.qNum} - numbering restarted (likely a trailing rubric/answer-key restatement)`);
        break;
      }
    }
  }

  const outputs: string[] = [];
  for (const seg of numberedSegments) {
    const spec = groupSpecs.get(seg.group);
    if (!spec) {
      warnings.push(`No spec metadata found for group ${seg.group} (Question ${seg.qNum})`);
      continue;
    }
    const parsed = parseQuestion(seg.blocks, spec, repoFolder, examCode, seg.qNum);
    if (!parsed || !parsed.stemHtml) {
      warnings.push(`Failed to parse Question ${seg.qNum} (group ${seg.group})`);
      continue;
    }

    const prefix = spec.type === 'essay' ? 'essay:' : 'mc:radio:';
    let block = `${prefix}${metaSpan(spec)}<br /><br />${parsed.stemHtml}###${seg.qNum}#^`;
    for (const choice of parsed.choices) {
      block += `\n${choice}#^`;
    }
    block += `\npoints:${spec.points}#^\ngroup:${seg.group}#^`;
    outputs.push(block);
  }

  return {
    text: normalizeOutputText(outputs.join('\n\n') + (outputs.length ? '\n\n' : '')),
    success: outputs.length > 0,
    questionCount: outputs.length,
    expectedQuestionCount,
    warnings,
  };
}
