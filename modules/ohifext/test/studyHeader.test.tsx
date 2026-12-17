/**
 * @jest-environment node
 */
/**
 * The series panel's study rows: the case's role, accession and date replace OHIF's own, the role
 * tag appears only beside other studies, and a study outside the case keeps OHIF's date. Breaks if
 * the panel names a study differently from the case or tags a lone study.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { formatDateTime } from "@/modules/datetime";
import { publishCaseStudies } from "@/modules/ohifext/caseStudies";
import type { ViewerStudy } from "@/modules/ohifext/reducer";
import {
  CaseStudyHeader,
  formatStudyDate,
} from "@/modules/ohifext/studyHeader";

const TARGET: ViewerStudy = {
  studyInstanceUid: "1.1",
  accession: "ACC-1",
  studyDate: "2026-07-31",
  description: "MR L-spine",
  role: "target",
};
const PRIOR: ViewerStudy = {
  ...TARGET,
  studyInstanceUid: "1.2",
  accession: "ACC-2",
  studyDate: "2025-09-14",
  role: "prior",
};

const render = (uid: string) =>
  renderToStaticMarkup(
    <CaseStudyHeader
      StudyInstanceUID={uid}
      date={"OHIF date"}
      description={"LUMBAR"}
    />,
  );

afterEach(() => publishCaseStudies([]));

describe("study header", () => {
  it("names a study of a multi-study case by role, accession and the case's date", () => {
    publishCaseStudies([TARGET, PRIOR]);
    const prior = render("1.2");
    expect(prior).toContain(">Prior<");
    expect(prior).toContain(">ACC-2<");
    expect(prior).toContain(`>${formatDateTime("2025-09-14", "studyDate")}<`);
    expect(prior).toContain(">LUMBAR<");
    expect(render("1.1")).toContain(">Target<");
  });

  it("tags no study when the case has one", () => {
    publishCaseStudies([TARGET]);
    const row = render("1.1");
    expect(row).toContain(">ACC-1<");
    expect(row).not.toContain(">Target<");
  });

  it("keeps OHIF's date for a study the case does not list", () => {
    publishCaseStudies([TARGET, PRIOR]);
    expect(render("9.9")).toContain(">OHIF date<");
  });

  it("writes dates as month, day and year and passes non-dates through", () => {
    expect(formatStudyDate("2026-07-31")).toBe("31 Jul 2026");
    expect(formatStudyDate("unknown")).toBe("unknown");
  });
});
