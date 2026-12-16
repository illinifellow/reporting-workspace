/**
 * `/dev/viewer`: temporary proof that several embedded OHIF viewers run on one page.
 *
 * Mounts two `<Viewer />` instances side by side on the target studies of the first two cases of the
 * signed-in user's worklist. Behind the session like every page. Removed once the dock's viewer pane
 * uses the component.
 */
import { useEffect, useState } from "react";
import { apiRequest } from "@/modules/http";
import { Viewer } from "@/modules/viewer";
import styles from "@/pages/dev/viewer.module.scss";

interface CaseListAnswer {
  cases: { id: string }[];
}

interface CaseAnswer {
  target: { studyInstanceUid: string };
}

/**
 * Loads the target StudyInstanceUIDs of the first two worklist cases.
 *
 * @returns The UIDs, in worklist order.
 * @throws ApiRequestError when the API refuses; Error when the worklist has fewer than two cases.
 */
const loadTwoTargets = async (): Promise<string[]> => {
  const { cases } = await apiRequest<CaseListAnswer>("/api/cases");
  if (cases.length < 2)
    throw new Error(
      `/dev/viewer needs two cases, the worklist has ${cases.length}`,
    );
  const details = await Promise.all(
    cases
      .slice(0, 2)
      .map(({ id }) => apiRequest<CaseAnswer>(`/api/cases/${id}`)),
  );
  return details.map(({ target }) => target.studyInstanceUid);
};

const DevViewerPage = () => {
  const [studyUids, setStudyUids] = useState<string[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    loadTwoTargets().then(setStudyUids, (error: unknown) =>
      setFailure(error instanceof Error ? error.message : String(error)),
    );
  }, []);
  if (failure) return <p>{failure}</p>;
  if (!studyUids) return null;
  return (
    <main className={styles.page}>
      {studyUids.map((uid, index) => (
        <div key={uid} className={styles.pane}>
          <Viewer studyUids={[uid]} instanceId={`dev${index + 1}`} />
        </div>
      ))}
    </main>
  );
};

export default DevViewerPage;
