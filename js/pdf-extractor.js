/**
 * PDF 텍스트 추출 + 이수증 필드 파싱 + (선택) OCR
 * ------------------------------------------------------------
 * - 우선 PDF.js 로 텍스트를 추출한다.
 * - 텍스트가 너무 짧으면(스캔본 가능성) OCR 옵션이 켜져있을 때 Tesseract.js 로 OCR 수행.
 * - 추출한 원문에서 '연수명 / 기간 / 이수시간 / 연수종류' 자동 파싱.
 */
(function () {
  // PDF.js worker
  if (window.pdfjsLib) {
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
  }

  async function extractTextFromPdf(file, { onProgress } = {}) {
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
    let full = '';
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const pageText = content.items.map(it => it.str).join(' ');
      full += pageText + '\n';
      if (onProgress) onProgress({ type: 'text', page: i, total: pdf.numPages });
    }
    return { text: full.trim(), pdf };
  }

  async function ocrPdf(file, { onProgress } = {}) {
    if (!window.Tesseract) throw new Error('Tesseract가 로드되지 않았습니다.');
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buf }).promise;

    // 워커 생성
    const worker = await Tesseract.createWorker(['kor', 'eng'], 1, {
      logger: m => {
        if (onProgress && m.status === 'recognizing text') {
          onProgress({ type: 'ocr', progress: m.progress });
        }
      }
    });

    let full = '';
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: 2.0 });
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: ctx, viewport }).promise;
      const { data: { text } } = await worker.recognize(canvas);
      full += text + '\n';
      if (onProgress) onProgress({ type: 'ocr-page', page: i, total: pdf.numPages });
    }
    await worker.terminate();
    return full.trim();
  }

  /**
   * 텍스트에서 이수증 필드 파싱 (휴리스틱)
   */
  function parseCertificate(raw) {
    const text = (raw || '').replace(/\s+/g, ' ').trim();
    const result = { courseName: '', period: '', hours: '', courseType: '' };

    // === 연수명 / 과정명 ===
    const courseRegexes = [
      /(?:연수\s*과정\s*명|과정\s*명|연수\s*명|과정)\s*[:：]?\s*([^\s].{2,80}?)(?=\s*(기간|수강|이수|연수\s*종류|교육기간|교육시간|시간|구분|성명|이름|$))/,
      /(?:교육\s*과정|프로그램\s*명)\s*[:：]?\s*([^\s].{2,80}?)(?=\s*(기간|수강|이수|종류|시간|구분|$))/
    ];
    for (const re of courseRegexes) {
      const m = text.match(re);
      if (m && m[1]) { result.courseName = cleanField(m[1]); break; }
    }

    // === 기간 / 수강기간 / 교육기간 ===
    const periodRegexes = [
      /(?:수강\s*기간|교육\s*기간|연수\s*기간|기간)\s*[:：]?\s*(\d{4}[./\-]\s*\d{1,2}[./\-]\s*\d{1,2}\s*[~\-–]\s*\d{4}[./\-]?\s*\d{1,2}[./\-]\s*\d{1,2})/,
      /(?:수강\s*기간|교육\s*기간|연수\s*기간|기간)\s*[:：]?\s*(\d{4}\s*[.\-\/]\s*\d{1,2}\s*[.\-\/]\s*\d{1,2}\s*[~\-–]\s*\d{1,2}\s*[.\-\/]\s*\d{1,2})/,
      /(\d{4}[.\-\/]\d{1,2}[.\-\/]\d{1,2}\s*[~\-–]\s*\d{4}[.\-\/]\d{1,2}[.\-\/]\d{1,2})/,
      /(\d{4}\.\s*\d{1,2}\.\s*\d{1,2}\.?\s*[~\-–]\s*\d{4}\.\s*\d{1,2}\.\s*\d{1,2}\.?)/
    ];
    for (const re of periodRegexes) {
      const m = text.match(re);
      if (m && m[1]) { result.period = cleanField(m[1]); break; }
    }

    // === 이수시간 ===
    const hoursRegexes = [
      /(?:이수\s*시간|교육\s*시간|연수\s*시간|총\s*시간|학습\s*시간)\s*[:：]?\s*(\d{1,4}\s*시간(?:\s*\d{1,2}\s*분)?)/,
      /(?:이수|교육|연수)\s*[:：]?\s*(\d{1,4}\s*시간)/,
      /(\d{1,4}\s*시간)\s*(?:이수|교육|연수)?/
    ];
    for (const re of hoursRegexes) {
      const m = text.match(re);
      if (m && m[1]) { result.hours = cleanField(m[1]); break; }
    }

    // === 연수종류 / 구분 ===
    const typeRegexes = [
      /(?:연수\s*종류|연수\s*구분|교육\s*구분|구분|종류)\s*[:：]?\s*([가-힣A-Za-z0-9()·\-\s]{2,30}?)(?=\s*(기간|시간|수강|이수|과정|연수|성명|$))/,
      /(?:연수\s*종류|연수\s*구분)\s*[:：]?\s*([^\s].{1,20})/
    ];
    for (const re of typeRegexes) {
      const m = text.match(re);
      if (m && m[1]) { result.courseType = cleanField(m[1]); break; }
    }

    // 특정 키워드로 연수종류 추정
    if (!result.courseType) {
      const keywords = ['직무연수', '자격연수', '특수연수', '원격연수', '집합연수', '혼합연수', '기본과정', '심화과정', '전문과정'];
      for (const k of keywords) {
        if (text.includes(k)) { result.courseType = k; break; }
      }
    }

    return result;
  }

  function cleanField(s) {
    return String(s || '')
      .replace(/[\s　]+/g, ' ')
      .replace(/^[:：\-\s]+|[:：\-\s]+$/g, '')
      .trim()
      .slice(0, 200);
  }

  window.PDFExtractor = {
    extractTextFromPdf,
    ocrPdf,
    parseCertificate
  };
})();
