/**
 * @file The patient sheet's pure helpers: history cleaning, the five fact rows, a study's short id.
 *
 * Fails when billing codes reach the reader, a fact row goes missing or moves, a missing fact
 * prints as a value, or a study without an accession loses its id.
 */
import {
  resolvePatientFacts,
  stripCodeMarks,
  studyShortId,
} from "@/modules/patient/format";
import { resolvePatientStrings } from "@/modules/patient/strings";

const strings = resolvePatientStrings("en");

describe("stripCodeMarks", () => {
  /** Codes and the brackets and commas they leave go; the words stay. */
  it("removes ICD marks and tidies what is left", () => {
    expect(
      stripCodeMarks(
        "Low back pain (ICD-10: M54.5), radiating ,, left\r\nICD:M51",
      ),
    ).toBe("Low back pain, radiating, left");
  });

  /** A history of codes alone is empty, so the sheet says there is none. */
  it("returns empty text for codes alone", () => {
    expect(stripCodeMarks("ICD-10: M54.5\n  ")).toBe("");
  });
});

describe("resolvePatientFacts", () => {
  /** Five rows in one order, numbers with units; fails when a row moves or a unit drops. */
  it("prints name, sex, age, birth date and weight", () => {
    const facts = resolvePatientFacts(
      {
        id: "p",
        displayName: "Jane Doe",
        sex: "f",
        birthDate: "1970-03-12",
        ageYears: 54,
        weightKg: 71.6,
        clinicalHistory: "",
      },
      strings,
    );
    expect(facts.map((fact) => [fact.key, fact.value])).toEqual([
      ["name", "Jane Doe"],
      ["sex", "Female"],
      ["age", "54 years"],
      ["birthDate", "12 Mar 1970"],
      ["weight", "72 kg"],
    ]);
  });

  /** Facts the case lacks are `null`, never "0 kg" or an empty name. */
  it("marks missing facts as null", () => {
    const facts = resolvePatientFacts(
      {
        id: "p",
        displayName: " ",
        sex: "",
        birthDate: "",
        ageYears: 0,
        weightKg: 0,
        clinicalHistory: "",
      },
      strings,
    );
    expect(facts.every((fact) => fact.value === null)).toBe(true);
  });
});

describe("studyShortId", () => {
  /** The accession wins; without one the UID's last part tells studies apart. */
  it("falls back to the UID tail", () => {
    expect(studyShortId({ accession: "ACC1", studyInstanceUid: "1.2.3" })).toBe(
      "ACC1",
    );
    expect(studyShortId({ accession: "", studyInstanceUid: "1.2.345" })).toBe(
      "345",
    );
  });
});
