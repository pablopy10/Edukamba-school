import { SharedSiteLayout } from "./shared/SharedSiteLayout";
import type { SchoolWebsitePayload, WebsiteTemplateId } from "./types";

type Props = {
  payload: SchoolWebsitePayload;
  preview?: boolean;
  /** Studio frame: mobile width must drive layout via container queries. */
  previewDevice?: "desktop" | "mobile";
  /** Force template without mutating payload (studio preview). */
  forceTemplate?: WebsiteTemplateId;
};

export function WebsiteRenderer({ payload, preview, previewDevice, forceTemplate }: Props) {
  const next: SchoolWebsitePayload = forceTemplate
    ? {
        ...payload,
        website: { ...payload.website, template_id: forceTemplate },
      }
    : payload;
  return <SharedSiteLayout payload={next} preview={preview} previewDevice={previewDevice} />;
}
