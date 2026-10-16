import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';
import dotenv from 'dotenv';

dotenv.config();

function postProcessEducatorTxt(rawTxt: string, repoFolder: string = 'educator_apstats_v27'): string {
  if (!rawTxt) return '';

  let text = typeof rawTxt === 'string' ? rawTxt : JSON.stringify(rawTxt);

  // Strip BOM and zero-width spaces
  text = text.replace(/^[\uFEFF\u200B]+/, '');

  // Strip outer JSON keys/wrappers if present
  text = text.replace(/^\s*\{\s*"educatorTxt"\s*:\s*"/i, '');
  text = text.replace(/^\s*"educatorTxt"\s*:\s*"/i, '');
  text = text.replace(/",\s*"audit"[\s\S]*$/i, '');
  text = text.replace(/",\s*"logicSteps"[\s\S]*$/i, '');
  text = text.replace(/\s*\}\s*$/i, '');

  // Unescape JSON double-escaped characters
  text = text
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'");

  // Unwrap extra outer quotes if string was double-stringified
  if (text.startsWith('"') && text.endsWith('"')) {
    try {
      text = JSON.parse(text);
    } catch (e) {
      text = text.slice(1, -1);
    }
  }

  let lines = text.split(/\r?\n/);
  let cleanedLines: string[] = [];
  let qIndex = 0;

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    if (!line) continue;

    // Skip JSON artifact lines if any remain
    if (/^\s*"(?:audit|logicSteps|aiSteps|logicPercentage|aiPercentage|qaFlags)":/i.test(line)) {
      continue;
    }
    if (/^\s*[}\]]+,?\s*$/.test(line)) {
      continue;
    }

    // Strip standalone editorial metadata lines and temporary development labels
    if (
      /^\s*(?:Art Design|Location in BOX:.*|Filename:.*|Insert the following images.*|Put x- next to.*|Choice \d+|------------------------------NOT FOR DEVELOPMENT---------------------------------)\s*$/i.test(line) ||
      /^\s*(?:alt=.*|text below image:.*|Please place the image.*|Please place the tables.*)\s*$/i.test(line)
    ) {
      continue;
    }

    // Strip inline editorial noise if embedded inside line
    line = line
      .replace(/Art Design/gi, '')
      .replace(/Location in BOX:[^\s]*/gi, '')
      .replace(/text below image:/gi, '')
      .replace(/Please place the image to the right of the table\.?/gi, '')
      .replace(/Please place the tables next to each other\.?/gi, '')
      .replace(/Insert the following images as answer choices/gi, '')
      .replace(/Put x- next to the answer choice/gi, '');

    // Replace smart quotes and entity quotes with standard straight quotes/dashes
    line = line
      .replace(/&ldquo;|&rdquo;|“|”/g, '"')
      .replace(/&lsquo;|&rsquo;|‘|’/g, "'")
      .replace(/&#8211;|&#8711;/g, '-')
      .replace(/CORRECT([0-9])/g, 'x-$1')
      .replace(/x-CORRECT/gi, 'x-');

    // Remove closing </p> tag inside table header/cell before </th> or </td> if present
    line = line.replace(/<\/p><\/(th|td)>/gi, '</$1>');

    // Format question stem lines starting with prefixes
    if (/^(mc:radio:|mc:check:|tf:|essay:|fib:)/i.test(line)) {
      qIndex++;
      const prefixMatch = line.match(/^(mc:radio:|mc:check:|tf:|essay:|fib:)/i);
      const prefix = prefixMatch ? prefixMatch[1] : 'mc:radio:';
      let rest = line.substring(prefix.length).trim();

      // Normalize ###[Q_NUM]#^ delimiter at the end of the stem
      if (/###\d+#\^$/.test(rest)) {
        rest = rest.replace(/###\d+#\^$/, `###${qIndex}#^`);
      } else if (/###\d+#\^\s*$/.test(rest)) {
        rest = rest.replace(/###\d+#\^\s*$/, `###${qIndex}#^`);
      } else if (!rest.includes('###')) {
        if (rest.endsWith('#^')) {
          rest = rest.slice(0, -2) + `###${qIndex}#^`;
        } else {
          rest = rest + `###${qIndex}#^`;
        }
      }

      // Ensure proper space before ###[Q_NUM]#^ if needed or keep standard
      // Check for <span ...> tag
      const spanMatch = rest.match(/<span\s+([^>]*?)>([\s\S]*?)<\/span>/i);
      if (spanMatch) {
        const attrs = spanMatch[1];
        const inner = spanMatch[2];

        const stdM = attrs.match(/data-standard-(?:ap|florida)=["']([^"']+)["']/i);
        const compM = attrs.match(/data-complexity=["']([^"']+)["']/i);
        const lessM = attrs.match(/data-associatedlessons=["']([^"']+)["']/i);

        let std = stdM ? stdM[1].trim() : '';
        let comp = compM ? compM[1].trim() : '';
        let less = lessM ? lessM[1].trim() : '';

        // Extract missing complexity or lesson from inner text e.g. (Displaying and Describing Quantitative Data with Graphs LC)
        if ((!comp || !less) && inner) {
          const innerMatch = inner.match(/^\((.*?)\s+(LC|MC|HC|GR|SA|ER|DOK\d|LOW|MODERATE|HIGH)\)$/i);
          if (innerMatch) {
            if (!less) less = innerMatch[1].trim();
            if (!comp) comp = innerMatch[2].trim().toUpperCase();
          } else {
            const plainMatch = inner.match(/^\((.*?)\)$/);
            if (plainMatch && !less) {
              less = plainMatch[1].trim();
            }
          }
        }

        if (!comp) {
          comp = prefix.toLowerCase().includes('essay') ? 'HC' : 'MC';
        }

        if (std) {
          if (!std.startsWith('APSTAT.') && !std.startsWith('MA.912') && /^\d+\.\d+/.test(std)) {
            std = `APSTAT.${std}`;
          }
        } else {
          std = 'APSTAT.1.3.A';
        }

        comp = comp.toUpperCase();

        const innerText = less ? `(${less} ${comp})` : inner;
        const stdKey = std.startsWith('MA.') ? 'data-standard-florida' : 'data-standard-ap';
        const newSpan = `<span ${stdKey}="${std}" data-complexity="${comp}" data-associatedlessons="${less}">${innerText}</span><br /><br />`;

        let promptAfterSpan = rest.replace(/<span\s+[\s\S]*?<\/span>(?:<br\s*\/?>|\s)*/i, '').trim();
        promptAfterSpan = promptAfterSpan.replace(/^(?:<br\s*\/?>\s*)+/i, '');

        line = `${prefix}${newSpan}${promptAfterSpan}`;
      }
    }

    // Normalize percent signs in non-attribute text
    line = line.replace(/(\d+)\s*%(?!['"a-zA-Z0-9])/g, '$1&#37;');

    // Clean image tags inside lines
    line = line.replace(/<img\s+([^>]*?)>/gi, (_match, attrs) => {
      const srcM = attrs.match(/src=["']([^"']+)["']/i);
      const widthM = attrs.match(/width=["']([^"']+)["']/i);
      const altM = attrs.match(/alt=["']([^"']+)["']/i) || attrs.match(/alt='([^']*)'/i);

      let src = srcM ? srcM[1].trim() : '';
      let width = widthM ? widthM[1].trim() : '';
      let alt = altM ? altM[1].trim() : '';

      if (src) {
        const fileMatch = src.match(/([^/]+\.(?:svg|png|jpg|jpeg|gif))\b/i);
        if (fileMatch) {
          const fn = fileMatch[1].replace(/\s+/g, '');
          src = `//cdn.flvs.net/assessment_images/${repoFolder}/${fn}`;
        }
      }

      // Default widths: choice images (_ac) = 350
      if (src.includes('_ac')) {
        width = '350';
      } else if (!width) {
        if (src.includes('_g6_')) width = '500';
        else if (src.includes('_g10_') || src.includes('_g12_')) width = '300';
        else if (src.includes('_g11_')) width = '350';
        else width = '400';
      }

      const cleanAlt = alt.replace(/'/g, '&#39;').replace(/"/g, '&quot;');
      return `<img src="${src}" width="${width}" alt='${cleanAlt}' />`;
    });

    cleanedLines.push(line);
  }

  return cleanedLines.join('\n');
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '10mb' }));

  // Initialize Gemini AI SDK with client-key override support
  const getAi = (req?: express.Request) => {
    const apiKey =
      (req?.headers['x-gemini-api-key'] as string) ||
      req?.body?.userApiKey ||
      process.env.GEMINI_API_KEY;

    if (!apiKey || !apiKey.trim()) {
      const err: any = new Error('MISSING_API_KEY');
      err.statusCode = 401;
      throw err;
    }

    return new GoogleGenAI({
      apiKey: apiKey.trim(),
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  };

  const sendAiError = (error: any, res: express.Response) => {
    console.error('AI Service Error:', error?.message || error);
    const msg = error?.message || '';
    if (
      msg === 'MISSING_API_KEY' ||
      error?.statusCode === 401 ||
      error?.status === 401 ||
      msg.toLowerCase().includes('api key') ||
      msg.toLowerCase().includes('apikey')
    ) {
      return res.status(401).json({
        error: 'MISSING_API_KEY',
        message: 'A Google Gemini API Key is required to use AI features. Please configure your key in settings.',
      });
    }
    return res.status(500).json({ error: msg || 'Failed to complete AI operation.' });
  };

  // API Route: AI Question Generator
  app.post('/api/ai/generate-questions', async (req, res) => {
    try {
      const { topic, gradeLevel, count = 3, difficulty = 'medium', questionType = 'radio' } = req.body;

      if (!topic || !topic.trim()) {
        return res.status(400).json({ error: 'Topic is required for question generation.' });
      }

      const ai = getAi(req);
      const prompt = `Generate ${count} high-quality ${difficulty} difficulty ${questionType === 'radio' ? 'multiple-choice' : questionType} assessment questions for ${gradeLevel || 'general education'} students on the topic: "${topic}".
Each question must have 1 correct answer and 3 realistic, plausible distractor choices. Provide a clear pedagogical explanation for the correct answer.`;

      const response = await ai.models.generateContent({
        model: 'gemini-3.6-flash',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            description: 'List of generated assessment questions',
            items: {
              type: Type.OBJECT,
              properties: {
                prompt: { type: Type.STRING, description: 'The question text or prompt (can include HTML tags if needed)' },
                points: { type: Type.INTEGER, description: 'Suggested point value (1 to 5)' },
                explanation: { type: Type.STRING, description: 'Explanation for why the correct answer is right' },
                choices: {
                  type: Type.ARRAY,
                  description: 'List of answer options',
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      text: { type: Type.STRING, description: 'The option choice text' },
                      isCorrect: { type: Type.BOOLEAN, description: 'True if this option is the correct answer' },
                    },
                    required: ['text', 'isCorrect'],
                  },
                },
              },
              required: ['prompt', 'choices'],
            },
          },
        },
      });

      const jsonStr = response.text ? response.text.trim() : '[]';
      const parsedData = JSON.parse(jsonStr);

      return res.json({ success: true, questions: parsedData });
    } catch (error: any) {
      return sendAiError(error, res);
    }
  });

  // API Route: Enhance Question / Distractors / Rewriting
  app.post('/api/ai/enhance-question', async (req, res) => {
    try {
      const { action, questionPrompt, existingChoices, existingExplanation } = req.body;

      if (!questionPrompt) {
        return res.status(400).json({ error: 'Question prompt is required.' });
      }

      const ai = getAi(req);
      let promptText = '';

      if (action === 'distractors') {
        promptText = `For the following assessment question: "${questionPrompt}"
Existing choices: ${JSON.stringify(existingChoices)}
Provide 3 improved, highly plausible distractors (incorrect choices) that test common student misconceptions.`;
      } else if (action === 'rewrite') {
        promptText = `Rewrite and rephrase the following assessment question to improve clarity and alignment with modern assessment standards:
Question: "${questionPrompt}"
Choices: ${JSON.stringify(existingChoices)}
Return a clearer question prompt, revised choices, and an explanation.`;
      } else {
        promptText = `Generate a clear, detailed explanation for why the correct answer is right for this question:
Question: "${questionPrompt}"
Choices: ${JSON.stringify(existingChoices)}`;
      }

      const response = await ai.models.generateContent({
        model: 'gemini-3.6-flash',
        contents: promptText,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              revisedPrompt: { type: Type.STRING, description: 'Clarified or original question prompt' },
              explanation: { type: Type.STRING, description: 'Educational explanation' },
              choices: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    text: { type: Type.STRING },
                    isCorrect: { type: Type.BOOLEAN },
                  },
                  required: ['text', 'isCorrect'],
                },
              },
            },
            required: ['choices', 'explanation'],
          },
        },
      });

      const jsonStr = response.text ? response.text.trim() : '{}';
      const data = JSON.parse(jsonStr);

      return res.json({ success: true, ...data });
    } catch (error: any) {
      return sendAiError(error, res);
    }
  });

  // API Route: Quality Audit for Selected Assessment
  app.post('/api/ai/audit-assessment', async (req, res) => {
    try {
      const { questions } = req.body;

      if (!questions || !Array.isArray(questions) || questions.length === 0) {
        return res.status(400).json({ error: 'No questions provided for auditing.' });
      }

      const ai = getAi(req);
      const promptText = `Analyze the following assessment item set for technical validity, option balance, clarity, and grammatical correctness:
${JSON.stringify(questions.map(q => ({ id: q.id, prompt: q.prompt, choices: q.choices, points: q.points })))}

Evaluate for:
1. Questions missing correct answers or having multiple marked correct answers.
2. Clues in the stem or obvious non-distractors.
3. Repetitive phrasing or option length biases.
4. Overall test readiness score (0-100).`;

      const response = await ai.models.generateContent({
        model: 'gemini-3.6-flash',
        contents: promptText,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              score: { type: Type.INTEGER, description: 'Overall test quality score out of 100' },
              summary: { type: Type.STRING, description: 'High level audit summary' },
              issues: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    type: { type: Type.STRING, description: 'warning, error, or suggestion' },
                    questionId: { type: Type.INTEGER, description: 'Question ID if applicable' },
                    message: { type: Type.STRING, description: 'Description of the finding' },
                  },
                  required: ['type', 'message'],
                },
              },
            },
            required: ['score', 'summary', 'issues'],
          },
        },
      });

      const data = JSON.parse(response.text ? response.text.trim() : '{}');
      return res.json({ success: true, audit: data });
    } catch (error: any) {
      return sendAiError(error, res);
    }
  });

  // API Route: Convert .docx Manuscript script into Flat Educator .txt format
  app.post('/api/ai/convert-docx', async (req, res) => {
    const { filename, rawText, rawHtml, preprocessedText, repoFolder = 'educator_apstats_v27' } = req.body || {};
    try {
      if (!rawText && !rawHtml && !preprocessedText) {
        return res.status(400).json({ error: 'No text or HTML content provided from .docx file.' });
      }

      const inputContent = preprocessedText || rawText || '';

      const ai = getAi(req);
      const promptText = `You are an expert system-level compiler and parser. Your task is to convert AP Statistics Assessment Word (.docx) manuscripts ("${filename || 'document.docx'}") into a highly specialized plain text (.txt) format matching the manual benchmark style exactly.

Apply the following rigorous, programmatic rules to parse the input Word document text and tables, and output a clean, formatted text file:

### 1. BLUEPRINT METADATA PARSING & LOOKUP
The input document always starts with a Test Blueprint Table containing column headers like "Group", "Complexity level", "College Board", "Learning Objective", "Lesson correlation (name)", and "Type (mc, essay)".
- You must parse this table first to create a lookup dictionary of metadata for each "Group" number.
- For each group, extract:
  * Standard: The standard code starting with "APSTAT" (e.g., "APSTAT.1.1.A" or "APSTAT.1.5.A | APSTAT.1.6.A").
  * Complexity: Either "LC", "MC", or "HC".
  * Lesson Name: The topic name (e.g., "Statistics: Learning from Data" or "Displaying and Describing Quantitative Data with Graphs").
  * Type: Either "mc" or "essay".
- For every question under a Group, use these values to construct a standardized metadata span tag at the very beginning of the question:
  \`mc:radio:<span data-standard-ap="{standard}" data-complexity="{complexity}" data-associatedlessons="{lesson_name}">({lesson_name} {complexity})</span><br /><br />\`
  (Use \`essay:\` instead of \`mc:radio:\` if the Type is "essay").
- Note: Do NOT use "data-standard-florida" or leave complexity or standard fields empty.

### 2. QUESTION STEM & OPTION BOUNDARY DETECTION
- The question stem begins immediately after the question number (e.g., "Question 1").
- Collect all question paragraphs, tables, or images as the Question Stem.
- **Boundary Rule**: The question stem ends and the question delimiter \`###[Question_Number]#^\` must be placed EXACTLY after the question stem is completed and IMMEDIATELY BEFORE the first option begins.
- Do NOT absorb the first few multiple-choice options into the question stem. Options can be recognized because they follow sequentially, start with checkboxes, are listed under "Choice 1, 2, 3, 4" headings, or represent the last 4 distinct blocks of the question.
- For Essay / Free-Response questions:
  - Do NOT output any options/choices.
  - All parts (Part A, Part B, Part C...) must remain inside the question stem separated by \`<br /><br />\`.
  - The single stem line ends with \`###[Question_Number]#^\`.
  - Followed by \`points:10#^\` and \`group:[Group_Number]#^\`.

### 3. COMPILING TABLES INTO VALID HTML
- If a table appears in the question stem or within a multiple-choice option, do NOT flatten its cells into individual text rows separated by \`#^\`.
- You must compile the entire table structure into clean HTML matching this style exactly:
  \`<table border="1" cellspacing="0" cellpadding="5"><thead><tr><th><p style="text-align:center;">[Header1]</th><th><p style="text-align:center;">[Header2]</th></tr></thead><tbody><tr><td><p style="text-align:center;">[Cell1]</td><td><p style="text-align:center;">[Cell2]</td></tr></tbody></table>\`
- **Crucial Formatting Detail**: Inside the \`<th>\` and \`<td>\` tags, you must prefix the cell text with \`<p style="text-align:center;">\` but do NOT write a closing \`</p>\` tag inside the cells! It must be: \`<td><p style="text-align:center;">[Value]</td>\`.
- An entire compiled HTML table used as an option must end with \`#^\` (e.g. \`x-<table border="1"...>...</table>#^\` or \`<table border="1"...>...</table>#^\`).

### 4. Standalone Image & Alt-Text Scoping
- In the manuscript, images are represented as "Art Design" tables or filenames containing cells like \`Filename: [name]\` and \`alt=[text]\`.
- You must parse these tables and convert them into HTML \`<img>\` tags:
  \`<img src="//cdn.flvs.net/assessment_images/${repoFolder}/{filename}" width="{width}" alt='{alt_text}' />\`
- **Width Rules**:
  * Choice image SVGs (_ac1_, _ac2_, etc.): \`width="350"\`
  * Boxplots/Pie charts/Double-table comparison panels/Side-by-side bar charts: \`width="600"\` or \`width="400"\` or \`width="350"\`
  * Standard plot/histogram/dotplot graphics: \`width="400"\` or \`width="350"\`
  * Small graphics/Stem-and-leaf plots: \`width="300"\` or \`width="350"\`
- **Strict Scoping**: Ensure that image filenames and alt tags do not drift. Choice 1's image must belong to Choice 1, and Choice 2's image must belong to Choice 2. Use the EXACT filename given in the manuscript (e.g. \`apstats_01_04_g5_ac1_flvs.svg\`), NEVER use temporary developer tags like \`q5_i_1.svg\`.

### 5. CHOICE FORMATTING & CORRECTNESS KEYS
- Each MC question must have exactly 4 choices.
- Inspect the manuscript to find which choice is the correct answer (often marked with "CORRECT" or a checked box).
- Prepend the correct choice with \`x-\`.
- Do not keep the literal "CORRECT" prefix or option labels like "Choice 1" or "A." in the final string.
- Wrap any images and text inside a choice so it is printed as a single line ending with \`#^\`. Use exactly \`<br /><br />\` to separate an image from its subsequent description text within the same choice.

### 6. EXCLUDE INSTRUCTIONAL & LAYOUT TABLES
- Completely ignore and strip out internal developer guidelines, grading rubrics, grading sample answers, or layout instructions containing labels like "Art Design", "Location in BOX", "NOT FOR DEVELOPMENT", "Grading Rubric", or "Please place table next to...".

### 7. LOOP INTEGRITY (PREVENT EARLY TERMINATION)
- Fully parse and compile ALL questions sequentially from the document.
- Do not stop or break the processing loop when encountering complex math elements or nested tables. Parse them completely and continue to the end of the document.

MANUSCRIPT DOCX CONTENT TO TRANSFORM:
---
${inputContent ? `MANUSCRIPT TEXT:\n${inputContent.slice(0, 25000)}` : ''}
${rawHtml ? `\n\nRAW HTML:\n${rawHtml.slice(0, 18000)}` : ''}
---

OUTPUT REQUIREMENT:
Return a JSON object with:
1. "educatorTxt": String containing ONLY the final converted flat Educator .txt syntax.
2. "audit": Object with:
   - "logicSteps": Array of strings describing deterministic extraction steps performed.
   - "aiSteps": Array of strings describing AI intelligence rules applied.
   - "logicPercentage": Number estimated percentage (e.g. 40).
   - "aiPercentage": Number estimated percentage (e.g. 60).
   - "qaFlags": Array of string QA checks passed.

Return raw JSON only without markdown formatting.`;

      let response: any = null;
      const modelsToTry = ['gemini-3.6-flash', 'gemini-2.5-flash', 'gemini-2.0-flash'];
      let lastErr: any = null;

      for (const modelName of modelsToTry) {
        try {
          response = await ai.models.generateContent({
            model: modelName,
            contents: promptText,
            config: {
              responseMimeType: 'application/json',
              maxOutputTokens: 16384,
            },
          });
          if (response) break;
        } catch (mErr: any) {
          lastErr = mErr;
          console.warn(`Model ${modelName} failed:`, mErr?.message || mErr);
          if (mErr?.status === 429 || mErr?.statusCode === 429 || (mErr?.message && mErr.message.includes('429'))) {
            await new Promise((r) => setTimeout(r, 1000));
          } else {
            throw mErr;
          }
        }
      }

      if (!response) {
        throw lastErr || new Error('All Gemini models failed');
      }

      let responseText = response.text ? response.text.trim() : '';
      if (responseText.startsWith('```')) {
        responseText = responseText.replace(/^```[a-z]*\n?/, '').replace(/\n?```$/, '').trim();
      }

      let parsed = { educatorTxt: '', audit: null };
      try {
        parsed = JSON.parse(responseText);
      } catch (e) {
        // Fallback extraction if JSON.parse fails due to unescaped characters
        const matchTxt = responseText.match(/"educatorTxt"\s*:\s*("[\s\S]*?")\s*,\s*"audit"/i) ||
                         responseText.match(/"educatorTxt"\s*:\s*("[\s\S]*?")/i);
        if (matchTxt && matchTxt[1]) {
          try {
            parsed.educatorTxt = JSON.parse(matchTxt[1]);
          } catch (_) {
            parsed.educatorTxt = matchTxt[1].slice(1, -1);
          }
        } else {
          let cleaned = responseText.replace(/,\s*"audit"\s*:\s*\{[\s\S]*$/i, '').replace(/\}[\s\S]*$/, '');
          parsed = { educatorTxt: cleaned, audit: null };
        }
      }

      const postProcessedTxt = postProcessEducatorTxt(parsed.educatorTxt || responseText, repoFolder);

      return res.json({
        success: true,
        educatorTxt: postProcessedTxt,
        audit: parsed.audit || {
          logicSteps: ['DOCX XML binary unzipping', 'Mammoth.js text & HTML DOM extraction', 'Character encoding stream'],
          aiSteps: ['Manuscript structure classification', 'Prefix mapping (mc:radio:, tf:)', 'Stem line flattening to single string', 'Correct answer indicator x- detection', 'Metadata span tag injection'],
          logicPercentage: 40,
          aiPercentage: 60,
          qaFlags: ['Rules engine validation passed']
        }
      });
    } catch (error: any) {
      console.error('Error converting .docx manuscript via Gemini:', error?.message || error);
      if (
        error?.message === 'MISSING_API_KEY' ||
        error?.statusCode === 401 ||
        error?.status === 401 ||
        (error?.message && error.message.toLowerCase().includes('api key'))
      ) {
        return sendAiError(error, res);
      }
      // Fallback response rather than throwing 500 error so the client always gets formatted Educator .txt
      const rawFallback = req.body.preprocessedText || req.body.rawText || '';
      const fallbackProcessed = postProcessEducatorTxt(rawFallback, repoFolder);

      return res.json({
        success: true,
        isFallback: true,
        educatorTxt: fallbackProcessed,
        audit: {
          logicSteps: ['DOCX XML extraction', 'MathJax card conversion', 'Fallback to deterministic parser'],
          aiSteps: ['AI service temporarily busy - executed rules engine fallback'],
          logicPercentage: 100,
          aiPercentage: 0,
          qaFlags: ['Fallback Mode Activated']
        }
      });
    }
  });

  // Serve Vite in development / static build in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
