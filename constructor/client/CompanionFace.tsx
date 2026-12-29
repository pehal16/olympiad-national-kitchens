// Each column is one profession. The three rows are neutral, blink and speaking.
export function CompanionFace({ kind }: { kind: string }) {
  return <i className={"buddy-face buddy-" + kind} aria-hidden="true" />;
}
