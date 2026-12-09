import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { getDocument, VerbosityLevel } from "pdfjs-dist/legacy/build/pdf.mjs";

type PdfTextItem = {str?: unknown; hasEOL?: unknown};
type ExtractBrowserPdfOptions = {
  maxBytes?: unknown;
  maxPages?: unknown;
  maxChars?: unknown;
  maxPageChars?: unknown;
  getDocumentImpl?: typeof getDocument;
};

const PDF_SIGNATURE = Buffer.from("%PDF-", "ascii");

export const MAX_BROWSER_PDF_BYTES = 16 * 1024 * 1024;
export const MAX_BROWSER_PDF_TEXT_PAGES = 100;
export const MAX_BROWSER_PDF_PAGE_CHARS = 20_000;
export const MAX_BROWSER_PDF_TEXT_CHARS = 200_000;

function boundedInteger(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(parsed)));
}

function assertPdfBuffer(buffer: unknown, maxBytes: number): asserts buffer is Buffer {
  if (!Buffer.isBuffer(buffer)) throw new Error("Browser PDF parser requires a Buffer.");
  if (buffer.length < PDF_SIGNATURE.length || buffer.length > maxBytes) {
    throw new Error(`Browser PDF exceeds the ${Math.floor(maxBytes / 1024 / 1024)} MB parsing limit.`);
  }
  if (buffer.subarray(0, Math.min(buffer.length, 1024)).indexOf(PDF_SIGNATURE) < 0) {
    throw new Error("Browser PDF data does not contain a valid PDF header.");
  }
}

function boundedPageText(items: unknown, maxChars: number) {
  let output = "";
  let truncated = false;
  for (const item of Array.isArray(items) ? items : []) {
    if (output.length >= maxChars) {
      truncated = true;
      break;
    }
    const textItem = item as PdfTextItem | null | undefined;
    if (!textItem || typeof textItem.str !== "string") continue;
    const normalized = textItem.str.replace(/\u0000/gu, "").replace(/\r\n?/gu, "\n");
    const separator = textItem.hasEOL === true ? "\n" : "";
    const remaining = maxChars - output.length;
    const chunk = `${normalized}${separator}`;
    if (chunk.length > remaining) {
      output += chunk.slice(0, remaining);
      truncated = true;
      break;
    }
    output += chunk;
  }
  return Object.freeze({ text: output, truncated });
}

async function parsePdfText(buffer: unknown, {
  maxBytes = MAX_BROWSER_PDF_BYTES,
  maxPages = MAX_BROWSER_PDF_TEXT_PAGES,
  maxChars = MAX_BROWSER_PDF_TEXT_CHARS,
  maxPageChars = MAX_BROWSER_PDF_PAGE_CHARS,
  getDocumentImpl = getDocument,
}: ExtractBrowserPdfOptions = {}) {
  const byteLimit = boundedInteger(maxBytes, MAX_BROWSER_PDF_BYTES, 1, MAX_BROWSER_PDF_BYTES);
  const pageLimit = boundedInteger(maxPages, MAX_BROWSER_PDF_TEXT_PAGES, 1, 250);
  const charLimit = boundedInteger(maxChars, MAX_BROWSER_PDF_TEXT_CHARS, 1, 1_000_000);
  const pageCharLimit = boundedInteger(maxPageChars, MAX_BROWSER_PDF_PAGE_CHARS, 1, 100_000);
  assertPdfBuffer(buffer, byteLimit);
  if (typeof getDocumentImpl !== "function") throw new Error("Browser PDF parser is unavailable.");

  const loadingTask = getDocumentImpl({
    data: new Uint8Array(buffer),
    disableWorker: true,
    disableFontFace: true,
    isEvalSupported: false,
    useSystemFonts: false,
    verbosity: VerbosityLevel.ERRORS,
  } as Parameters<typeof getDocument>[0]);
  if (!loadingTask?.promise || typeof loadingTask.destroy !== "function") {
    throw new Error("Browser PDF parser returned an invalid loading task.");
  }

  try {
    const document = await loadingTask.promise;
    const pageCount = boundedInteger(document?.numPages, 0, 0, 1_000_000);
    if (!document || typeof document.getPage !== "function" || pageCount < 1) {
      throw new Error("Browser PDF parser could not read any pages.");
    }

    const pages = [];
    let remaining = charLimit;
    let truncated = pageCount > pageLimit;
    const count = Math.min(pageCount, pageLimit);
    for (let pageNumber = 1; pageNumber <= count && remaining > 0; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      if (!page || typeof page.getTextContent !== "function") {
        throw new Error(`Browser PDF parser could not read page ${pageNumber}.`);
      }
      const textContent = await page.getTextContent({ disableNormalization: false });
      const perPageLimit = Math.min(pageCharLimit, remaining);
      const bounded = boundedPageText(textContent?.items, perPageLimit);
      pages.push({ pageNumber, text: bounded.text });
      if (bounded.truncated) truncated = true;
      remaining -= bounded.text.length;
      if (typeof page.cleanup === "function") page.cleanup();
    }
    if (pages.length < count) truncated = true;

    return {
      parser: "pdfjs-dist",
      pageCount,
      pages,
      truncated,
      textChars: pages.reduce((sum, page) => sum + page.text.length, 0),
    };
  } finally {
    await loadingTask.destroy().catch(() => {});
  }
}

// Use a separate thread for the potentially CPU-intensive parser. The MCP
// runtime stays responsive and can stop a document that exceeds its budget.
type PdfTextResult=Awaited<ReturnType<typeof parsePdfText>>;
const PDF_PARSE_TIMEOUT_MS=30_000;
export async function extractBrowserPdfText(buffer:unknown,options:ExtractBrowserPdfOptions={}):Promise<PdfTextResult>{
  if(options.getDocumentImpl)return parsePdfText(buffer,options);
  const maxBytes=boundedInteger(options.maxBytes,MAX_BROWSER_PDF_BYTES,1,MAX_BROWSER_PDF_BYTES);
  assertPdfBuffer(buffer,maxBytes);
  const bytes=new Uint8Array(buffer);
  const {maxPages,maxChars,maxPageChars}=options;
  return new Promise<PdfTextResult>((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{
      workerData:{kind:"equinox-pdf-text",bytes,options:{maxBytes,maxPages,maxChars,maxPageChars}},
      transferList:[bytes.buffer],execArgv:[],
      resourceLimits:{maxOldGenerationSizeMb:256,maxYoungGenerationSizeMb:32},
    });
    let settled=false;
    const finish=(error:Error|null,result?:PdfTextResult)=>{
      if(settled)return;
      settled=true;clearTimeout(timer);
      void worker.terminate().catch(()=>{});
      if(error)reject(error);else resolve(result!);
    };
    const timer=setTimeout(()=>finish(new Error("Browser PDF parsing exceeded its time budget.")),PDF_PARSE_TIMEOUT_MS);
    worker.once("message",(message:{ok:boolean;result?:PdfTextResult;error?:string})=>{
      if(message?.ok&&message.result)finish(null,message.result);
      else finish(new Error(message?.error||"Browser PDF parsing failed."));
    });
    worker.once("error",error=>finish(error instanceof Error?error:new Error(String(error))));
    worker.once("exit",code=>finish(new Error("Browser PDF parser exited before returning a result ("+code+").")));
  });
}
if(!isMainThread&&workerData?.kind==="equinox-pdf-text"){
  void parsePdfText(Buffer.from(workerData.bytes),workerData.options).then(
    result=>parentPort?.postMessage({ok:true,result}),
    error=>parentPort?.postMessage({ok:false,error:error instanceof Error?error.message.slice(0,1000):"PDF parser failed."}),
  );
}

export const __test = Object.freeze({ assertPdfBuffer, boundedPageText });
