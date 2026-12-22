/** Pieces the Sources, Settings, connect and compare forms share. */
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { t } from "../../../shared/i18n/i18n";
import { announce, focusHeading } from "../a11y";
import { SrOnly } from "../components/basics";

/**
 * Two-step destructive action: the button turns into "Question? [Action]
 * [Cancel]" in place. Focus goes to Cancel (the safe choice), Escape
 * cancels, and focus returns to the button that started it. Once it's done
 * that button may be gone or switched off, so the card's heading takes over.
 * `first` is a safe step offered next to the question (a backup); while it runs, `wait` keeps the
 * action off.
 */
export function ConfirmButton({
	label,
	confirm,
	onConfirm,
	disabled,
	first,
	wait,
}: {
	label: string;
	confirm: string;
	onConfirm: () => void | Promise<void>;
	disabled?: boolean;
	first?: ReactNode;
	wait?: boolean;
}) {
	const [asking, setAsking] = useState(false);
	const start = useRef<HTMLButtonElement>(null);
	const cancel = useRef<HTMLButtonElement>(null);
	const returnFocus = useRef(false);
	useEffect(() => {
		if (asking) cancel.current?.focus();
		else if (returnFocus.current) {
			returnFocus.current = false;
			start.current?.focus();
		}
	}, [asking]);
	const stop = () => {
		returnFocus.current = true;
		setAsking(false);
	};
	if (!asking)
		return (
			<button
				ref={start}
				type="button"
				className="btn-outline is-small is-danger"
				disabled={disabled}
				onClick={() => setAsking(true)}
			>
				{label}
			</button>
		);
	return (
		<fieldset
			className="confirm"
			onKeyDown={(e) => {
				if (e.key === "Escape") {
					e.preventDefault();
					stop();
				}
			}}
		>
			<legend className="confirm-q">{confirm}</legend>
			{first}
			<button
				type="button"
				className="btn-danger is-small"
				disabled={wait}
				onClick={async (e) => {
					const card = e.currentTarget.closest("section");
					setAsking(false);
					await onConfirm();
					// Unless the user went on to something else meanwhile.
					requestAnimationFrame(() => {
						if (document.activeElement === document.body) focusHeading(card);
					});
				}}
			>
				{label}
			</button>
			<button ref={cancel} type="button" className="btn-outline is-small" onClick={stop}>
				{t("Cancel")}
			</button>
		</fieldset>
	);
}

export function Card({
	title,
	description,
	sent,
	head,
	children,
	focus,
	className,
}: {
	title: string;
	description?: ReactNode;
	/** What leaves this device, and to whom. */
	sent?: ReactNode;
	head?: ReactNode;
	children: ReactNode;
	focus?: boolean;
	className?: string;
}) {
	const ref = useRef<HTMLElement>(null);
	const id = useId();
	// Arriving from a link to this card: bring that card into view and put the cursor in its first field.
	useEffect(() => {
		if (!focus || !ref.current) return;
		ref.current.scrollIntoView({ block: "start" });
		const target = ref.current.querySelector<HTMLInputElement | HTMLButtonElement>("input:not([type=file]), button");
		if (target && !target.disabled) target.focus({ preventScroll: true });
		else focusHeading(ref.current);
	}, [focus]);
	return (
		<section className={`source-card${className ? ` ${className}` : ""}`} ref={ref} aria-labelledby={id}>
			<div className="source-head">
				<div>
					<h2 id={id}>{title}</h2>
					{description && <p className="muted">{description}</p>}
					{sent && <p className="muted small source-sent">{sent}</p>}
				</div>
				{head}
			</div>
			{children}
		</section>
	);
}

/**
 * Label, then hint, then error, then the input (GOV.UK order), wired with aria-describedby.
 * A field that gets the focus with its error has it read out. After Enter the focus was in the
 * field all along, so nothing would be read: then the error is announced.
 */
export function Field({
	label,
	hint,
	error,
	inputRef,
	...input
}: {
	label: string;
	hint?: string;
	error?: string;
	inputRef?: React.Ref<HTMLInputElement>;
} & React.InputHTMLAttributes<HTMLInputElement>) {
	const id = useId();
	useEffect(() => {
		if (error && document.activeElement?.id === id) announce(t("Error: ") + error);
	}, [error, id]);
	const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-err` : null].filter(Boolean).join(" ") || undefined;
	return (
		<div className={`field${error ? " has-error" : ""}`}>
			<label htmlFor={id}>{label}</label>
			{hint && (
				<span id={`${id}-hint`} className="field-hint">
					{hint}
				</span>
			)}
			{error && (
				<span id={`${id}-err`} className="field-error">
					<SrOnly>{t("Error: ")}</SrOnly>
					{error}
				</span>
			)}
			<input
				ref={inputRef}
				id={id}
				aria-invalid={error ? true : undefined}
				aria-describedby={describedBy}
				spellCheck={false}
				autoCapitalize="off"
				{...input}
			/>
		</div>
	);
}
