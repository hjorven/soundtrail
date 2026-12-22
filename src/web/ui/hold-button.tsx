/**
 * A button to look at something else for a moment: hold it to see it, let go to come back. A short
 * press, Enter and Space switch it on and off instead, so nobody has to hold anything.
 */
import { type ReactNode, useRef } from "react";

/** A press longer than this was held, so letting go ends it. */
const HOLD_MS = 300;

export function HoldButton({
	on,
	onChange,
	children,
}: {
	on: boolean;
	onChange: (on: boolean) => void;
	children: ReactNode;
}) {
	/** Since when the finger is down, and whether it was on before that. */
	const press = useRef<{ at: number; was: boolean } | null>(null);
	return (
		<button
			type="button"
			className="btn-outline hold-button"
			aria-pressed={on}
			onPointerDown={(e) => {
				if (e.button !== 0 || !e.isPrimary) return;
				press.current = { at: performance.now(), was: on };
				e.currentTarget.setPointerCapture(e.pointerId);
				onChange(true);
			}}
			onPointerUp={() => {
				const p = press.current;
				press.current = null;
				if (p && (p.was || performance.now() - p.at > HOLD_MS)) onChange(false);
			}}
			onPointerCancel={() => {
				if (press.current) onChange(press.current.was);
				press.current = null;
			}}
			// A long touch would open the browser's menu instead.
			onContextMenu={(e) => e.preventDefault()}
			onKeyDown={(e) => {
				// A key held down would flicker between the two.
				if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault();
				if (e.key !== "Escape" || !on) return;
				e.preventDefault();
				onChange(false);
			}}
			// Only keys and screen readers: a pointer has already been answered above.
			onClick={(e) => e.detail === 0 && onChange(!on)}
		>
			{children}
		</button>
	);
}
