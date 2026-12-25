import path from 'path';
import { PDFLoader } from '@langchain/community/document_loaders/fs/pdf';
import { DocxLoader } from '@langchain/community/document_loaders/fs/docx';
import { CSVLoader } from '@langchain/community/document_loaders/fs/csv';
import { TextLoader } from 'langchain/document_loaders/fs/text';
import { UnstructuredLoader } from '@langchain/community/document_loaders/fs/unstructured';
import { BaseDocumentLoader } from '@langchain/core/document_loaders/base';

const UNSTRUCTURED_HOSTED_URL = 'https://api.unstructured.io/general/v0/general';

const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.markdown', '.mdx', '.json', '.jsonl', '.html', '.htm', '.xml',
  '.yaml', '.yml', '.toml', '.ini', '.log', '.tsv', '.rst', '.srt', '.vtt',
]);

/**
 * Picks the loader for a file by extension. UnstructuredLoader uploads the file to a remote
 * service, so it is only used when the operator configured one. Returns null when unsupported.
 */
function createLoader(filePath: string): BaseDocumentLoader | null {
  const extension = path.extname(filePath).toLowerCase();
  if (extension === '.pdf') return new PDFLoader(filePath);
  // mammoth cannot read the older .doc format, so it falls through to Unstructured
  if (extension === '.docx') return new DocxLoader(filePath);
  if (extension === '.csv') return new CSVLoader(filePath);
  if (TEXT_EXTENSIONS.has(extension)) return new TextLoader(filePath);

  const apiUrl = process.env.UNSTRUCTURED_API_URL?.trim();
  const apiKey = process.env.UNSTRUCTURED_API_KEY?.trim();
  if (!apiUrl && !apiKey) return null;
  return new UnstructuredLoader(filePath, { apiUrl: apiUrl || UNSTRUCTURED_HOSTED_URL, apiKey });
}

export function canLoadFileContent(filePath: string): boolean {
  return createLoader(filePath) !== null;
}

export function unsupportedFileMessage(filePath: string): string {
  return `unsupported file type "${path.extname(filePath)}", set UNSTRUCTURED_API_URL or UNSTRUCTURED_API_KEY to index it: ${filePath}`;
}

export async function loadFileContent(filePath: string): Promise<string> {
  const loader = createLoader(filePath);
  if (!loader) {
    throw new Error(unsupportedFileMessage(filePath));
  }
  try {
    const docs = await loader.load();
    return docs.map((doc) => doc.pageContent).join('\n');
  } catch (error) {
    console.error('File loading error:', error);
    throw new Error(`can not load file: ${filePath}`);
  }
}
