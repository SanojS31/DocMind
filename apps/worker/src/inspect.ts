import {
  connectMongo,
  disconnectMongo,
  Document,
  DocumentChunk,
  IngestionRun,
} from "@docmind/core";
import { isObjectId } from "@docmind/shared";
import { buildWorkerConfig, loadRootEnv } from "./config.js";

/** Prints what the worker produced for one document:  pnpm --filter @docmind/worker inspect <documentId> */
async function main(): Promise<void> {
  const documentId = process.argv[2];
  if (!documentId || !isObjectId(documentId)) {
    console.error("Usage: pnpm --filter @docmind/worker inspect <documentId>");
    process.exit(1);
  }
  loadRootEnv();
  await connectMongo(buildWorkerConfig().mongoUrl);

  const doc = await Document.findById(documentId);
  if (!doc) {
    console.error("No document with that id.");
    process.exit(1);
  }
  console.log(
    `\n${doc.fileName} [${doc.sourceType}] status=${doc.status} pages=${doc.pageCount ?? "-"} chunks=${doc.chunkCount ?? "-"} version=${doc.ingestionVersion}`,
  );
  if (doc.errorCode) console.log(`error: ${doc.errorCode} - ${doc.errorMessage}`);

  const runs = await IngestionRun.find({ documentId }).sort({ version: 1 });
  for (const run of runs) {
    console.log(`run v${run.version}: ${run.status}, stage=${run.stage}, attempts=${run.attempts}`);
  }

  const chunks = await DocumentChunk.find({
    documentId,
    ingestionVersion: doc.ingestionVersion,
  }).sort({
    chunkIndex: 1,
  });
  console.log("");
  // Optional 3rd argument: "full" prints every chunk in full, a number prints just that chunk in full.
  const mode = process.argv[3];
  const fullIndex = mode !== undefined && /^\d+$/.test(mode) ? Number(mode) : null;
  for (const c of chunks) {
    const pages =
      c.pageStart === null
        ? "-"
        : c.pageStart === c.pageEnd
          ? `p${c.pageStart}`
          : `p${c.pageStart}-${c.pageEnd}`;
    const head = `#${c.chunkIndex} ${pages} ~${c.tokenCount}t [${c.sectionTitle ?? "no section"}]`;
    if (mode === "full" || c.chunkIndex === fullIndex) {
      console.log(`${head}\n${c.text}\n${"-".repeat(60)}`);
    } else {
      console.log(`${head} ${c.text.replace(/\s+/g, " ").slice(0, 90)}...`);
    }
  }

  await disconnectMongo();
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
