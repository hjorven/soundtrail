import { useEffect, useId, useRef } from "react";

/**
 * On/off settings that apply immediately are switches (NN/g, Material 3).
 * The whole row is the label, so clicking the text toggles it too; the
 * explanation is linked as its description. `focus`: a link led here.
 */
export function SwitchRow({
	label,
	hint,
	checked,
	onChange,
	disabled,
	focus,
}: {
	label: string;
	hint: string;
	checked: boolean;
	onChange: (v: boolean) => void;
	disabled?: boolean;
	focus?: boolean;
}) {
	const id = useId();
	const input = useRef<HTMLInputElement>(null);
	useEffect(() => {
		if (!focus) return;
		// After the page change has put its own scroll position and focus.
		const frame = requestAnimationFrame(() => {
			input.current?.closest("label")?.scrollIntoView({ block: "center" });
			input.current?.focus({ preventScroll: true });
		});
		return () => cancelAnimationFrame(frame);
	}, [focus]);
	return (
		<label className={`option${disabled ? " is-off" : ""}`}>
			<span>
				{label}
				<span id={`${id}-hint`} className="muted small block">
					{hint}
				</span>
			</span>
			<input
				ref={input}
				type="checkbox"
				role="switch"
				aria-checked={checked}
				className="switch"
				checked={checked}
				disabled={disabled}
				aria-describedby={`${id}-hint`}
				onChange={(e) => onChange(e.target.checked)}
			/>
		</label>
	);
}
