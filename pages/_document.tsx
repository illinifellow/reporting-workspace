/**
 * Document shell: puts the theme from the cookie on <html> during the server render, so the first
 * paint is already in the reader's theme, and names the tab icon (without one the browser asks for
 * `/favicon.ico` and logs its 404 on every page).
 */
import Document, {
  Head,
  Html,
  Main,
  NextScript,
  type DocumentContext,
  type DocumentInitialProps,
} from "next/document";
import { THEME_CONFIG, themeFromCookie, type ThemeName } from "@/modules/theme";

/** Props the document renders with. */
type WorkspaceDocumentProps = DocumentInitialProps & { theme: ThemeName };

/** The document. */
export default class WorkspaceDocument extends Document<WorkspaceDocumentProps> {
  /**
   * Reads the theme cookie of the request.
   *
   * @param context - Document context.
   * @returns Initial props plus the theme.
   */
  static override async getInitialProps(
    context: DocumentContext,
  ): Promise<WorkspaceDocumentProps> {
    const initialProps = await Document.getInitialProps(context);
    return {
      ...initialProps,
      theme: themeFromCookie(context.req?.headers.cookie),
    };
  }

  override render() {
    const { theme } = this.props;
    const canvas = THEME_CONFIG.themes.find(
      (entry) => entry.name === theme,
    )?.canvas;
    return (
      <Html lang={"en"} data-theme={theme}>
        <Head>
          <meta name={"theme-color"} content={canvas} />
          <link rel={"icon"} href={"/favicon.svg"} type={"image/svg+xml"} />
        </Head>
        <body>
          <Main />
          <NextScript />
        </body>
      </Html>
    );
  }
}
