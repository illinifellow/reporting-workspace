/**
 * The global preloader, mounted once in `_app` over every page. It is in the server render, so the
 * first frame the browser paints is the preloader in the theme of the cookie, never a half-drawn
 * page; it raises the boot flags once mounted and fades out in one step when the page on screen is
 * ready by its condition in `modules/boot/readiness`.
 */
import { useRouter } from "next/router";
import { useEffect, useMemo } from "react";
import { Preloader } from "@/components/preloader";
import { bootActions } from "@/modules/boot/reducer";
import { selectPageReady } from "@/modules/boot/readiness";
import { defineStrings, useStrings } from "@/modules/i18n";
import { ensureMonoFontLoaded } from "@/modules/monoFont";
import rawStrings from "@/modules/boot/strings.yaml";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/** Strings of the global preloader. */
interface BootStrings {
  wordmark: string;
  loading: string;
}

const resolveBootStrings = defineStrings<BootStrings>(
  rawStrings,
  "modules/boot/strings.yaml",
);

/** @returns The preloader over the page on screen until that page is ready. */
export const BootCover = () => {
  const dispatch = useAppDispatch();
  const { pathname } = useRouter();
  const strings = useStrings(resolveBootStrings);
  const selectReady = useMemo(() => selectPageReady(pathname), [pathname]);
  const ready = useAppSelector(selectReady);
  useEffect(() => {
    dispatch(bootActions.MOUNTED());
    // A font that fails to load leaves the fallback face; the page is revealed either way.
    void Promise.allSettled([
      ensureMonoFontLoaded(),
      document.fonts.ready,
    ]).then(() => dispatch(bootActions.FONTS_LOADED()));
  }, [dispatch]);
  return (
    <Preloader
      ready={ready}
      wordmark={strings.wordmark}
      label={strings.loading}
    />
  );
};
