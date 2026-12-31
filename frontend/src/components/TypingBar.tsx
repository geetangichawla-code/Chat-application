interface TypingBarProps {
  users: string[];
}

/** Shows who is typing in the active room; renders nothing when idle. */
export function TypingBar({ users }: TypingBarProps) {
  if (users.length === 0) return null;

  let text: string;
  if (users.length === 1) {
    text = `${users[0]} is typing`;
  } else if (users.length === 2) {
    text = `${users[0]} and ${users[1]} are typing`;
  } else {
    text = `${users[0]}, ${users[1]} and ${users.length - 2} more are typing`;
  }

  return (
    <div className="typing-bar active" role="status" aria-live="polite">
      <span className="typing-dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      <span className="typing-label">{text}…</span>
    </div>
  );
}
