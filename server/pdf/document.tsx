/**
 * The report PDF page, drawn with `@react-pdf/renderer` from the report's JSON document.
 *
 * Reproduces the approved design: the organization's logo, name, address and email (a logo
 * placeholder when the report's author has no organization) and the "Radiology report" title block, the
 * study title, a grey patient panel, the report sections (sans small-caps headings, serif text, key
 * images at their natural size up to the column width with the caption below), and a footer with the
 * patient, accession and page numbers. Variants: draft (diagonal "DRAFT — NOT SIGNED" watermark and
 * a red footer note), on hold and signed (signature block with the radiologist's portrait, name, the
 * signing moment with its zone, on hold also until when it may be reopened, and the signature id,
 * document digest and verification address in small Courier, with a QR code of that address on
 * the right). Fonts: the PDF base fonts Helvetica,
 * Times and Courier. The product's Decima Mono X is not embedded: the renderer draws its
 * WOFF2 files (the only form in `public/fonts`) as blank glyphs.
 */
import {
  Document,
  Font,
  Image,
  Page,
  Path,
  StyleSheet,
  Svg,
  Text,
  View,
} from "@react-pdf/renderer";
import type { ReactNode } from "react";
import { SERVER_CONFIG } from "@/server/config";
import type { DocumentNode } from "@/server/report/document";
import { qrPath } from "@/server/pdf/qr";

// Report text is not hyphenated: words break only at spaces.
Font.registerHyphenationCallback((word) => [word]);

/** Page size (A4) and side margin, in points: the text column is what remains. */
export const PAGE = { width: 595.28, height: 841.89, margin: 50 };

/** Width of the text column, in points. */
export const COLUMN_WIDTH = PAGE.width - 2 * PAGE.margin;

/** Colours of the PDF, from `server/config.yaml` → `report.pdfPalette`. */
const PALETTE = SERVER_CONFIG.report.pdfPalette;
const INK = PALETTE.ink;
const MUTED = PALETTE.muted;
const PANEL = PALETTE.panel;
/** Side of the signer's portrait in the signature block, pt; the name line is centred on it. */
const SIGNATURE_AVATAR = 22;
/** Side of the verification QR code, pt: the height of the signature block's text. */
const SIGNATURE_QR = 59;
const DRAFT_RED = PALETTE.draft;

const styles = StyleSheet.create({
  page: {
    paddingTop: 34,
    paddingBottom: 60,
    paddingHorizontal: PAGE.margin,
    fontFamily: "Times-Roman",
    fontSize: 9.5,
    lineHeight: 1.45,
    color: INK,
  },
  top: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  logo: {
    width: 116,
    height: 44,
    borderWidth: 0.75,
    borderStyle: "dashed",
    borderColor: PALETTE.logoFrame,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  logoText: { fontFamily: "Helvetica", fontSize: 8.5, color: MUTED },
  // The logo as tall as the three text lines beside it, parted from them by a hairline in the
  // frame colour; name over address over email, one rhythm.
  organization: { flexDirection: "row", alignItems: "center" },
  organizationLogo: { height: 34, objectFit: "contain" },
  organizationText: {
    marginLeft: 10,
    paddingLeft: 10,
    borderLeftWidth: 0.75,
    borderLeftColor: PALETTE.logoFrame,
    justifyContent: "center",
  },
  organizationName: {
    fontFamily: "Helvetica-Bold",
    fontSize: 10,
    lineHeight: 1.25,
    color: INK,
  },
  organizationContact: {
    fontFamily: "Helvetica",
    fontSize: 7.5,
    lineHeight: 1.35,
    color: MUTED,
  },
  titleBlock: { alignItems: "flex-end" },
  kicker: {
    fontFamily: "Helvetica-Bold",
    fontSize: 8.5,
    letterSpacing: 1.6,
    color: PALETTE.kicker,
  },
  reportDate: {
    fontFamily: "Helvetica",
    fontSize: 8,
    color: MUTED,
    marginTop: 3,
  },
  studyTitle: {
    fontFamily: "Helvetica-Bold",
    fontSize: 15,
    marginTop: 20,
    marginBottom: 9,
  },
  panel: {
    backgroundColor: PANEL,
    borderRadius: 4,
    paddingHorizontal: 11,
    paddingVertical: 8,
    flexDirection: "row",
    flexWrap: "wrap",
    marginBottom: 12,
  },
  field: { width: "33.33%", marginVertical: 2.5 },
  fieldLabel: {
    fontFamily: "Helvetica-Bold",
    fontSize: 6.5,
    letterSpacing: 0.9,
    color: MUTED,
  },
  fieldValue: { fontFamily: "Helvetica", fontSize: 8.5, marginTop: 1.5 },
  sectionHeading: {
    fontFamily: "Helvetica-Bold",
    fontSize: 7.5,
    letterSpacing: 1.2,
    color: PALETTE.heading,
    marginTop: 10,
    marginBottom: 3,
  },
  partHeading: {
    fontFamily: "Helvetica-Bold",
    fontSize: 8.5,
    marginTop: 6,
    marginBottom: 2,
  },
  paragraph: { marginBottom: 5 },
  listItem: { flexDirection: "row", marginBottom: 4 },
  listMark: { width: 14, paddingLeft: 3 },
  listBody: { flex: 1 },
  figure: { marginTop: 2, marginBottom: 7 },
  image: { borderRadius: 3 },
  caption: { fontFamily: "Helvetica", fontSize: 7, color: MUTED, marginTop: 3 },
  signature: {
    marginTop: 26,
    paddingTop: 10,
    borderTopWidth: 0.5,
    borderTopColor: PALETTE.rule,
    flexDirection: "row",
    alignItems: "flex-start",
  },
  avatar: {
    width: SIGNATURE_AVATAR,
    height: SIGNATURE_AVATAR,
    borderRadius: SIGNATURE_AVATAR / 2,
    marginRight: 8,
  },
  signatureText: { flex: 1 },
  signer: {
    fontFamily: "Helvetica-Bold",
    fontSize: 11,
    lineHeight: 1.2,
    marginTop: (SIGNATURE_AVATAR - 11 * 1.2) / 2,
  },
  signedLine: {
    fontFamily: "Helvetica",
    fontSize: 8,
    lineHeight: 1.25,
    color: PALETTE.signed,
  },
  proof: { marginTop: 5 },
  proofLine: {
    fontFamily: "Courier",
    fontSize: 6,
    lineHeight: 1.3,
    color: MUTED,
  },
  qr: { marginLeft: 12, alignItems: "center" },
  qrCaption: {
    fontFamily: "Helvetica",
    fontSize: 5.5,
    color: MUTED,
    marginTop: 2,
  },
  footer: {
    position: "absolute",
    top: PAGE.height - 38,
    left: PAGE.margin,
    right: PAGE.margin,
    flexDirection: "row",
    justifyContent: "space-between",
    fontFamily: "Helvetica",
    fontSize: 7,
    color: MUTED,
  },
  footerDraft: { fontFamily: "Helvetica-Bold", color: DRAFT_RED },
  watermarkLayer: {
    position: "absolute",
    top: 0,
    left: 0,
    width: PAGE.width,
    height: PAGE.height,
    alignItems: "center",
    justifyContent: "center",
  },
  watermark: {
    fontFamily: "Helvetica-Bold",
    fontSize: 52,
    color: DRAFT_RED,
    opacity: 0.09,
    transformOrigin: "50% 50%",
    transform: "rotate(-42deg)",
  },
});

/** A key image ready to draw. */
export interface PdfImage {
  /** PNG or JPEG bytes. */
  data: Buffer;
  /** Drawn size in points (natural size, scaled down to the column). */
  width: number;
  height: number;
}

/** Everything the page shows. */
export interface ReportPdfProps {
  variant: "draft" | "onHold" | "signed";
  reportDate: string;
  studyTitle: string;
  patient: { name: string; birthDate: string; sex: string };
  study: { date: string; description: string; accession: string };
  document: DocumentNode;
  images: Record<string, PdfImage>;
  signer: { name: string; portrait: Buffer | null } | null;
  /** Lines under the name: "Electronically signed 16 Dec 2026, 14:32 CET", on hold also "May be reopened until 16 Dec 2026, 14:42 CET". */
  signedLines: string[];
  /** Proof lines under the signed lines: signature id, digest and where to verify; `null`: unsigned or none stored. */
  signature: { id: string; digest: string; verifyUrl: string } | null;
  /** Left footer note. */
  footerNote: string;
  /** The author's organization: logo (PNG bytes, `null`: none), name and contacts in the header. */
  organization: {
    name: string;
    address: string;
    email: string;
    logo: Buffer | null;
  } | null;
}

/**
 * Text of a node.
 *
 * @param node - A node.
 * @returns Its plain text.
 */
const plain = (node: DocumentNode): string =>
  node.type === "text"
    ? (node.text ?? "")
    : (node.content ?? []).map(plain).join("");

/**
 * Inline content with marks.
 *
 * @param nodes - Inline nodes.
 * @returns Text runs.
 */
const inlines = (nodes: DocumentNode[] = []): ReactNode[] =>
  nodes.map((node, index) => {
    if (node.type === "hardBreak") return "\n";
    const marks = new Set((node.marks ?? []).map((mark) => mark.type));
    const family =
      marks.has("bold") && marks.has("italic")
        ? "Times-BoldItalic"
        : marks.has("bold")
          ? "Times-Bold"
          : marks.has("italic")
            ? "Times-Italic"
            : undefined;
    return marks.size ? (
      <Text
        key={index}
        style={{
          ...(family ? { fontFamily: family } : {}),
          ...(marks.has("underline") ? { textDecoration: "underline" } : {}),
        }}
      >
        {node.text}
      </Text>
    ) : (
      (node.text ?? "")
    );
  });

/**
 * Draws one block.
 *
 * @param node - Block node.
 * @param key - React key.
 * @param images - Key images by id.
 * @returns The element, or null for an image without a file.
 */
const block = (
  node: DocumentNode,
  key: string,
  images: Record<string, PdfImage>,
): ReactNode => {
  switch (node.type) {
    case "heading":
      return Number(node.attrs?.level) <= 2 ? (
        <Text key={key} style={styles.sectionHeading} minPresenceAhead={30}>
          {plain(node).toUpperCase()}
        </Text>
      ) : (
        <Text key={key} style={styles.partHeading} minPresenceAhead={24}>
          {plain(node)}
        </Text>
      );
    case "paragraph":
      return (
        <Text key={key} style={styles.paragraph}>
          {inlines(node.content)}
        </Text>
      );
    case "bulletList":
    case "orderedList":
      return (
        <View key={key}>
          {(node.content ?? []).map((item, index) => (
            <View key={index} style={styles.listItem} wrap={false}>
              <Text style={styles.listMark}>
                {node.type === "orderedList" ? `${index + 1}.` : "•"}
              </Text>
              <View style={styles.listBody}>
                {(item.content ?? []).map((child, childIndex) =>
                  child.type === "paragraph" ? (
                    <Text key={childIndex}>{inlines(child.content)}</Text>
                  ) : (
                    block(child, `${key}.${index}.${childIndex}`, images)
                  ),
                )}
              </View>
            </View>
          ))}
        </View>
      );
    case "keyImage": {
      const image = images[String(node.attrs?.id)];
      if (!image) return null;
      const caption = (node.content ?? []).find(
        (child) => child.type === "caption",
      );
      return (
        <View key={key} style={styles.figure} wrap={false}>
          <Image
            src={{ data: image.data, format: "png" }}
            style={{
              ...styles.image,
              width: image.width,
              height: image.height,
            }}
          />
          {caption && plain(caption) ? (
            <Text style={styles.caption}>{inlines(caption.content)}</Text>
          ) : null}
        </View>
      );
    }
    default:
      return null;
  }
};

/**
 * QR code of the signature's verification address with the caption "Scan to verify", drawn as
 * vector at the right of the signature block.
 *
 * @param props.url - Verification address the code encodes.
 */
export const VerifyCode = (props: { url: string }) => {
  const code = qrPath(props.url);
  return (
    <View style={styles.qr}>
      <Svg
        width={SIGNATURE_QR}
        height={SIGNATURE_QR}
        viewBox={`0 0 ${code.size} ${code.size}`}
      >
        <Path d={code.d} fill={INK} />
      </Svg>
      <Text style={styles.qrCaption}>Scan to verify</Text>
    </View>
  );
};

/**
 * The report PDF.
 *
 * @param props - {@link ReportPdfProps}.
 * @returns The `Document` element to render.
 */
export const ReportPdf = (props: ReportPdfProps) => {
  const fields: [string, string][] = [
    ["PATIENT", props.patient.name],
    ["DATE OF BIRTH", props.patient.birthDate],
    ["SEX", props.patient.sex],
    ["STUDY DATE", props.study.date],
    ["STUDY", props.study.description],
    ["ACCESSION", props.study.accession],
  ];
  return (
    <Document
      title={`${props.studyTitle} — ${props.patient.name}`}
      author={props.signer?.name}
    >
      <Page size={"A4"} style={styles.page}>
        {props.variant === "draft" ? (
          <View style={styles.watermarkLayer} fixed>
            <Text style={styles.watermark}>{"DRAFT — NOT SIGNED"}</Text>
          </View>
        ) : null}
        <View style={styles.top}>
          {props.organization ? (
            <View style={styles.organization}>
              {props.organization.logo ? (
                <Image
                  src={{ data: props.organization.logo, format: "png" }}
                  style={styles.organizationLogo}
                />
              ) : null}
              <View style={styles.organizationText}>
                <Text style={styles.organizationName}>
                  {props.organization.name}
                </Text>
                <Text style={styles.organizationContact}>
                  {props.organization.address}
                </Text>
                <Text style={styles.organizationContact}>
                  {props.organization.email}
                </Text>
              </View>
            </View>
          ) : (
            <View style={styles.logo}>
              <Text style={styles.logoText}>{"Your logo here"}</Text>
            </View>
          )}
          <View style={styles.titleBlock}>
            <Text style={styles.kicker}>{"RADIOLOGY REPORT"}</Text>
            <Text
              style={styles.reportDate}
            >{`Report date ${props.reportDate}`}</Text>
          </View>
        </View>
        <Text style={styles.studyTitle}>{props.studyTitle}</Text>
        <View style={styles.panel}>
          {fields.map(([label, value]) => (
            <View key={label} style={styles.field}>
              <Text style={styles.fieldLabel}>{label}</Text>
              <Text style={styles.fieldValue}>{value}</Text>
            </View>
          ))}
        </View>
        {(props.document.content ?? []).map((node, index) =>
          block(node, String(index), props.images),
        )}
        {props.variant !== "draft" && props.signer ? (
          <View style={styles.signature} wrap={false}>
            {props.signer.portrait ? (
              <Image
                src={{ data: props.signer.portrait, format: "png" }}
                style={styles.avatar}
              />
            ) : null}
            <View style={styles.signatureText}>
              <Text style={styles.signer}>{props.signer.name}</Text>
              {props.signedLines.map((line) => (
                <Text key={line} style={styles.signedLine}>
                  {line}
                </Text>
              ))}
              {props.signature ? (
                <View style={styles.proof}>
                  <Text style={styles.proofLine}>
                    {`Signature ID: ${props.signature.id}`}
                  </Text>
                  <Text style={styles.proofLine}>
                    {`Document digest: ${props.signature.digest}`}
                  </Text>
                  <Text style={styles.proofLine}>
                    {`Verify at ${props.signature.verifyUrl}`}
                  </Text>
                </View>
              ) : null}
            </View>
            {props.signature ? (
              <VerifyCode url={props.signature.verifyUrl} />
            ) : null}
          </View>
        ) : null}
        <View style={styles.footer} fixed>
          <Text
            style={props.variant === "draft" ? styles.footerDraft : undefined}
          >
            {props.footerNote}
          </Text>
          <Text
            render={({ pageNumber, totalPages }) =>
              `${props.patient.name} · ${props.study.accession} · Page ${pageNumber} of ${totalPages}`
            }
          />
        </View>
      </Page>
    </Document>
  );
};
