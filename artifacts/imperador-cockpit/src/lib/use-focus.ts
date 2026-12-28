import { useEffect, useRef, useState } from "react";
import type {
  FocusActive,
  FocusExecution,
  FocusSegmentKind,
  StudySession,
} from "@imperador/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useV1, useV1Query } from "./v1-context";
import { postCommand } from "./v1-api";

export const segmentLabel: Record<FocusSegmentKind, string> = {
  focus: "Foco",
  short_break: "Pausa curta",
  long_break: "Pausa longa",
  interruption: "Interrupção",
  leisure: "Lazer",
  unmeasured: "Fora da medição",
};

function targetSeconds(ex: FocusExecution): number | null {
  switch (ex.current) {
    case "focus":
      return ex.focusMinutes * 60;
    case "short_break":
      return ex.breakMinutes * 60;
    case "long_break":
      return (ex.pomodoro?.longBreakMinutes ?? ex.breakMinutes * 3) * 60;
    default:
      return null;
  }
}

export function useFocus() {
  const { scope, session } = useV1();
  const qc = useQueryClient();
  const q = useV1Query<FocusActive>(`/api/v1/focus/active?scope=${scope}`, {
    refetchInterval: 30000,
  });
  const [now, setNow] = useState(() => Date.now());
  const offset = useRef(0);
  const data = q.data;
  const ex = data && !data.otherScope ? data.execution : null;
  const studyId =
    scope === "pessoal" && data?.studySession ? data.study?.id : null;
  const studyQuery = useV1Query<StudySession>(
    studyId
      ? `/api/v1/study/sessions/${encodeURIComponent(studyId)}?scope=pessoal`
      : null,
  );
  const study = studyQuery.data ?? null;

  useEffect(() => {
    if (data?.serverNow)
      offset.current = new Date(data.serverNow).getTime() - Date.now();
  }, [data?.serverNow]);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  // sinal de vida enquanto a execução está aberta
  const focusReference = data?.focus ?? (ex ? { id: ex.id, scope: ex.scope, version: ex.version } : null);
  const hbKey = focusReference ? `${focusReference.id}:${focusReference.version}` : null;
  useEffect(() => {
    if (!hbKey || !focusReference) return;
    const { id, version, scope: sc } = focusReference;
    let sending = false;
    const t = window.setInterval(() => {
      if (sending) return;
      sending = true;
      postCommand(session.csrfToken, {
        type: "focus.heartbeat",
        scope: sc,
        executionId: id,
        expectedVersion: version,
      })
        .catch(() => undefined)
        .finally(() => {
          sending = false;
          void qc.invalidateQueries({ queryKey: ["v1", `/api/v1/focus/active?scope=${scope}`] });
        });
    }, 50000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hbKey, session.csrfToken, scope, qc]);

  const studyReference = data?.studySession ? data.study : null;
  const studyHeartbeatKey =
    studyReference?.status === "active"
      ? `${studyReference.id}:${studyReference.version}`
      : null;
  useEffect(() => {
    if (!studyHeartbeatKey || !studyReference) return;
    const { id, version } = studyReference;
    let sending = false;
    const sendHeartbeat = () => {
      if (sending || !window.navigator.onLine) return;
      sending = true;
      postCommand(session.csrfToken, {
        type: "studySession.heartbeat",
        scope: "pessoal",
        id,
        expectedVersion: version,
      })
        .catch(() => undefined)
        .finally(() => {
          sending = false;
          if (studyId)
            void qc.invalidateQueries({
              queryKey: [
                "v1",
                `/api/v1/study/sessions/${encodeURIComponent(studyId)}?scope=pessoal`,
              ],
            });
          void qc.invalidateQueries({
            queryKey: ["v1", `/api/v1/focus/active?scope=${scope}`],
          });
        });
    };
    const timer = window.setInterval(sendHeartbeat, 50000);
    window.addEventListener("online", sendHeartbeat);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", sendHeartbeat);
    };
  }, [studyHeartbeatKey, session.csrfToken, scope, qc, studyId]);

  let elapsed = 0;
  let remaining: number | null = null;
  if (ex?.currentStartedAt) {
    elapsed = Math.max(
      0,
      (now + offset.current - new Date(ex.currentStartedAt).getTime()) / 1000,
    );
    const target = targetSeconds(ex);
    remaining = target == null ? null : target - elapsed;
  }
  const serverNow = now + offset.current;
  const studyDelta =
    study?.status === "active" && study.lastHeartbeatAt
      ? Math.max(0, (serverNow - Date.parse(study.lastHeartbeatAt)) / 1000)
      : 0;
  const studyUncertain =
    study?.status === "recovery_required" || studyDelta > 20 * 60;
  const studyElapsed =
    (study?.effectiveSeconds ?? 0) + (studyUncertain ? 0 : studyDelta);
  const display = study
    ? studyElapsed
    : ex
      ? remaining != null
        ? Math.max(0, remaining)
        : elapsed
      : 25 * 60;
  const kind: "idle" | "focus" | "break" | "interruption" = study
    ? study.status === "active" && !studyUncertain
      ? "focus"
      : "interruption"
    : !ex
      ? "idle"
      : ex.current === "focus" || ex.current === "leisure"
        ? "focus"
        : ex.current === "interruption"
          ? "interruption"
          : "break";

  return {
    query: q,
    active: data,
    execution: ex,
    elapsed,
    remaining,
    display,
    kind,
    overdue: remaining != null && remaining < 0,
    study,
    studyQuery,
    studyElapsed,
    studyUncertain,
    serverNow,
  };
}
