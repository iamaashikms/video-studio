/** Shows whichever large window is open on top of the editor: versions, comparison or templates. */
import { useEffect } from "react";
import { player } from "../store.ts";
import { TemplatesDialog } from "../templates/TemplatesDialog.tsx";
import { AiDialog } from "../assistant/AiDialog.tsx";
import { ReferenceDialog } from "../storyboard/ReferenceDialog.tsx";
import { Compare } from "./Compare.tsx";
import { VersionsDialog } from "./VersionsDialog.tsx";
import { openOverlay, useOverlay } from "./versions.ts";

export function Overlay() {
  const open = useOverlay((s) => s.open), close = () => openOverlay(null);
  useEffect(() => { if (open) player.current?.pause(); }, [open]);
  if (open?.kind === "versions") return <VersionsDialog onClose={close} />;
  if (open?.kind === "compare") return <Compare a={open.a} b={open.b} onClose={close} />;
  if (open?.kind === "templates") return <TemplatesDialog pick={open.pick} onClose={close} />;
  if (open?.kind === "reference") return <ReferenceDialog assetId={open.assetId} onClose={close} />;
  if (open?.kind === "ai") return <AiDialog onClose={close} />;
  return null;
}
