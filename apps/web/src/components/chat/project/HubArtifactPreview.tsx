import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { ArtifactThumbnail } from "~/components/artifacts/ArtifactThumbnail";
import { FileEntryIcon } from "~/components/chat/FileEntryIcon";
import { useLocalImagePreview } from "~/components/LocalImagePreview";
import { useTranslation } from "~/i18n";
import { projectReadFileQueryOptions } from "~/lib/projectReactQuery";

import { hubArtifactTextExcerpt, type HubArtifact } from "./hubArtifacts.logic";

interface ArtifactPreviewProps {
  readonly artifact: HubArtifact;
  readonly root: string;
}

function ArtifactIconPreview({ artifact }: { readonly artifact: HubArtifact }) {
  return (
    <span className="absolute inset-0 grid place-items-center text-hub-ink-2">
      <FileEntryIcon pathValue={artifact.relativePath} kind="file" className="size-5" />
    </span>
  );
}

function ArtifactImagePreview({ artifact, root }: ArtifactPreviewProps) {
  const { status, imgProps } = useLocalImagePreview({
    src: artifact.relativePath,
    cwd: root,
    cacheKey: artifact.modifiedAt,
  });
  if (status === "error") return <ArtifactIconPreview artifact={artifact} />;
  return <img {...imgProps} alt="" className="absolute inset-0 size-full object-cover" />;
}

function ArtifactFilePreview({ artifact, root }: ArtifactPreviewProps) {
  const file = useQuery(
    projectReadFileQueryOptions({ cwd: root, relativePath: artifact.relativePath }),
  );
  const { refetch } = file;
  const shownVersionRef = useRef(artifact.modifiedAt);
  useEffect(() => {
    if (shownVersionRef.current === artifact.modifiedAt) return;
    shownVersionRef.current = artifact.modifiedAt;
    void refetch();
  }, [artifact.modifiedAt, refetch]);
  const contents = file.data?.contents;
  if (!contents) return <ArtifactIconPreview artifact={artifact} />;
  if (artifact.previewKind === "html") {
    return <ArtifactThumbnail title={artifact.name} html={contents} />;
  }
  const [heading, ...body] = hubArtifactTextExcerpt(contents).split("\n");
  return (
    <span className="hub-artifact-page absolute start-0 top-0 flex h-[300%] w-[300%] origin-top-left scale-[0.333333] flex-col gap-2 overflow-hidden px-[18px] py-5 text-start rtl:origin-top-right">
      <span className="line-clamp-2 font-hub-heading">{heading}</span>
      <span className="whitespace-pre-line">{body.join("\n")}</span>
    </span>
  );
}

export function HubArtifactPreview(props: ArtifactPreviewProps) {
  if (props.artifact.previewKind === "image") return <ArtifactImagePreview {...props} />;
  if (props.artifact.previewKind === "icon")
    return <ArtifactIconPreview artifact={props.artifact} />;
  return <ArtifactFilePreview {...props} />;
}

export function HubArtifactThumbnail({
  artifact,
  root,
  onOpen,
}: ArtifactPreviewProps & { readonly onOpen: (artifact: HubArtifact) => void }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      title={artifact.name}
      aria-label={t("workspace:hubOpenArtifact", { value0: artifact.name })}
      onClick={() => onOpen(artifact)}
      className="hub-focus hub-artifact-thumbnail relative size-[92px] cursor-pointer overflow-hidden rounded-[12px]"
    >
      <HubArtifactPreview artifact={artifact} root={root} />
    </button>
  );
}
