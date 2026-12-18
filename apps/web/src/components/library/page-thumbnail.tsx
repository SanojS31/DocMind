"use client";

import { useEffect, useRef, useState } from "react";
import { useFirstPageText, type Document } from "@/lib/hooks/use-documents";
import { useInViewOnce } from "@/lib/hooks/use-in-view";
import { getPdfThumbnail } from "@/lib/pdf/thumbnail";

const PREVIEW_CHARS = 400;

function ExtensionLabel({ doc }: { doc: Document }) {
  return (
    <span className="absolute right-2 bottom-2 text-[10px] font-medium tracking-wide text-neutral-400 uppercase">
      {doc.sourceType}
    </span>
  );
}

/** A blank sheet with a few grey lines, shown until a real preview exists. */
function BlankPage() {
  return (
    <div className="flex h-full flex-col gap-[6%] p-[12%]" aria-hidden>
      <div className="h-[3%] w-2/3 rounded-sm bg-neutral-200" />
      <div className="h-[2%] w-full rounded-sm bg-neutral-100" />
      <div className="h-[2%] w-full rounded-sm bg-neutral-100" />
      <div className="h-[2%] w-5/6 rounded-sm bg-neutral-100" />
      <div className="h-[2%] w-full rounded-sm bg-neutral-100" />
      <div className="h-[2%] w-3/4 rounded-sm bg-neutral-100" />
    </div>
  );
}

function PdfPage({ doc, visible }: { doc: Document; visible: boolean }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const ready = visible && doc.status === "INDEXED";

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    getPdfThumbnail(doc.id, doc.updatedAt).then(
      (url) => !cancelled && setSrc(url),
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
  }, [ready, doc.id, doc.updatedAt]);

  if (src) {
    return <img src={src} alt="" className="h-full w-full object-cover object-top" draggable={false} />;
  }
  return (
    <>
      <BlankPage />
      {ready && !failed && (
        <div className="skeleton absolute inset-0 opacity-60" style={{ borderRadius: 0 }} aria-hidden />
      )}
      <ExtensionLabel doc={doc} />
    </>
  );
}

function TextPage({ doc, visible }: { doc: Document; visible: boolean }) {
  const { data: text } = useFirstPageText(doc, PREVIEW_CHARS, visible);
  return (
    <>
      {text ? (
        <p className="h-full overflow-hidden px-[10%] pt-[10%] text-[6px] leading-[1.5] break-words whitespace-pre-wrap text-neutral-500">
          {text}
        </p>
      ) : (
        <BlankPage />
      )}
      <ExtensionLabel doc={doc} />
    </>
  );
}

export function PageThumbnail({ doc }: { doc: Document }) {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useInViewOnce(ref);
  return (
    <div ref={ref} className="relative h-full w-full bg-white">
      {doc.sourceType === "pdf" ? (
        <PdfPage doc={doc} visible={visible} />
      ) : (
        <TextPage doc={doc} visible={visible} />
      )}
    </div>
  );
}
