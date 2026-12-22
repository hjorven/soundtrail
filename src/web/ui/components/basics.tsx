/**
 * Building blocks every page uses. Visual rules come from the brand book; interaction
 * rules follow established patterns (WAI-ARIA APG, GOV.UK, Material 3, Apple HIG).
 * Comments say which, where it isn't obvious.
 */
import {
	Component,
	type CSSProperties,
	createContext,
	type ReactNode,
	useContext,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { useApp } from "../../../app/state";
import { LANG, t } from "../../../shared/i18n/i18n";
import { PERIOD_LABELS, type PeriodId } from "../../../shared/providers/periods";
import { type Query, useReportBusy } from "../data";
import { useFill } from "../fx/fill";
import { useMotion } from "../fx/motion";
import { Icon } from "./icons";

/**
 * Button label while it works: three dots that step along like the trail,
 * then the word. Says the action is running, not how far it is.
 */
export function Busy({ text }: { text: string }) {
	return (
		<span className="busy">
			<span className="busy-dots" aria-hidden="true">
				<i />
				<i />
				<i />
			</span>
			{text}
		</span>
	);
}

/**
 * Indeterminate progress bar: for waits with no known length (reading a big
 * export). A Mint segment travels along a grey track; without motion it's a
 * static striped track plus the label.
 */
export function Progress({ label }: { label: string }) {
	return (
		<div className="progress-wrap">
			<div className="progress" role="progressbar" aria-label={label}>
				<span />
			</div>
			<span className="muted small">{label}</span>
		</div>
	);
}

/** Text only screen readers hear (link purpose, units, "opens in a new tab"). */
export function SrOnly({ children }: { children: ReactNode }) {
	return <span className="sr-only">{children}</span>;
}

/** Every link to Spotify opens a new tab; WCAG G201 asks to say so in advance. */
export const NEW_TAB = t(" (opens Spotify in a new tab)");

/**
 * The mark: an S-shaped trail. Dotted = history, solid = now, ring = you are
 * here. Under 24 px the ring becomes a solid dot (brand book, Logo).
 * Brand book 02: Mint mark on dark surfaces; Night mark with a Mint trail on
 * light surfaces and on Mint. The 13/48 corner radius and Figtree ExtraBold
 * wordmark (lowercase, −4.5% tracking) are set in the SVG and the stylesheet.
 * The art is nudged (-1, -1.75) in the 48 grid so its ink is centred in the square.
 */
type MarkTone = "onDark" | "onLight";
export function Logo({ size = 32, tone = "onDark" }: { size?: number; tone?: MarkTone }) {
	const small = size < 24;
	const colour =
		tone === "onDark" ? undefined : ({ "--mark-bg": "var(--bg)", "--mark-fg": "var(--accent)" } as CSSProperties);
	return (
		<svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" style={colour}>
			<rect width="48" height="48" rx="13" fill="var(--mark-bg, var(--accent))" />
			<g
				transform="translate(1 -1.75)"
				fill="none"
				stroke="var(--mark-fg, var(--bg))"
				strokeWidth={small ? 4.8 : 4.4}
				strokeLinecap="round"
			>
				<path d="M34 12.5H21.5a6 6 0 0 0 0 12" strokeDasharray={small ? "0.01 7" : "0.01 6.6"} />
				<path d="M21.5 24.5h5a6 6 0 0 1 0 12H17" />
				<circle cx="15" cy="36.5" r="5" fill="var(--mark-fg, var(--bg))" stroke="none" />
				{!small && <circle cx="15" cy="36.5" r="1.8" fill="var(--mark-bg, var(--accent))" stroke="none" />}
			</g>
		</svg>
	);
}

export function Lockup({ size = 32, tone = "onDark" }: { size?: number; tone?: MarkTone }) {
	return (
		<span className="lockup">
			<Logo size={size} tone={tone} />
			<span className="wordmark">soundtrail</span>
			{/* Says up front that this is a beta, wherever the logo appears. */}
			<span className="beta-tag">Beta</span>
		</span>
	);
}

/**
 * Where a block's "Updating" goes: beside the nearest heading, so it never lies on top of
 * something else. Several blocks under one heading show it once (CSS).
 * undefined = no heading offers a place; the block is then only dimmed.
 */
export const NoteSlot = createContext<HTMLElement | null | undefined>(undefined);

/** [the place itself, the value for the NoteSlot.Provider around the blocks that use it]. */
export function useNoteSlot(): [ReactNode, HTMLElement | null] {
	const [el, setEl] = useState<HTMLElement | null>(null);
	return [<span key="slot" className="note-slot" ref={setEl} aria-hidden="true" />, el];
}

/** Shorter waits show nothing: a flash of text says less than the new numbers do. */
const NOTE_AFTER_MS = 400;
const NOTE_END_MS = 450;

/**
 * "Updating" for one query, or whose numbers are still up after a period switch. The three dots
 * step along while it loads and close into a line with a ring when the answer is there.
 * `dim` says that what is on screen belongs to another period or order.
 */
export function useUpdateNote(q: Pick<Query<unknown>, "refreshing" | "error" | "old">): {
	note: ReactNode;
	dim: boolean;
} {
	const slot = useContext(NoteSlot);
	const motion = useMotion();
	const { periodId } = useApp();
	const [phase, setPhase] = useState<"off" | "on" | "end">("off");
	const failed = q.error !== undefined;
	useEffect(() => {
		if (q.refreshing) {
			const timer = setTimeout(() => setPhase("on"), NOTE_AFTER_MS);
			return () => clearTimeout(timer);
		}
		setPhase((p) => (p === "on" && motion && !failed ? "end" : "off"));
		const timer = setTimeout(() => setPhase("off"), NOTE_END_MS);
		return () => clearTimeout(timer);
	}, [q.refreshing, motion, failed]);
	const dim = phase === "on" && !!q.old;
	const of = q.old?.of;
	const label =
		of && of !== periodId ? t("Still showing: {period}", { period: PERIOD_LABELS[of as PeriodId] }) : t("Updating");
	const note =
		phase !== "off" && slot
			? createPortal(
					<span className={`update-note${phase === "end" ? " is-end" : ""}`}>
						<span className="busy-dots">
							<i />
							<i />
							<i />
						</span>
						<span className="update-text">{label}</span>
					</span>,
					slot,
				)
			: null;
	return { note, dim };
}

/**
 * Section with a title. "Show all" only appears when there is more to see
 * (the list filled its limit); its accessible name says what "all" is.
 */
export function Shelf({
	title,
	more,
	aside,
	children,
}: {
	title: string;
	more?: string;
	aside?: ReactNode;
	children: ReactNode;
}) {
	const [slot, slotEl] = useNoteSlot();
	return (
		<section className="shelf" aria-label={title}>
			<div className="shelf-head">
				<div className="shelf-title">
					<h2>{title}</h2>
					{slot}
				</div>
				<div className="shelf-aside">
					{aside}
					{more && (
						<a className="shelf-more" href={more}>
							{t("Show all")}
							{/* "Show all tracks"; German keeps the noun as it is: "Alle zeigen: Songs". */}
							<SrOnly>{LANG === "de" ? `: ${title}` : ` ${title.toLowerCase()}`}</SrOnly>
							<Icon name="chevron" size={16} />
						</a>
					)}
				</div>
			</div>
			<NoteSlot.Provider value={slotEl}>{children}</NoteSlot.Provider>
		</section>
	);
}

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
	state = { failed: false };
	static getDerivedStateFromError() {
		return { failed: true };
	}
	render() {
		return this.state.failed ? (
			<p className="note is-error">{t("This part couldn't be shown.")}</p>
		) : (
			this.props.children
		);
	}
}

/**
 * Loading, error and empty states shared by every block.
 * - First load: a still placeholder in the shape of the content (components/shapes.tsx), which
 *   takes its colours when the data arrives (fx/fill.ts).
 * - Refreshing: the old data stays; "Updating" stands beside the heading. Numbers of another
 *   period are dimmed as well, so nobody reads them as the new ones.
 * - Failed: a block with an older copy shows it, one without stays quiet (a dotted trail). What
 *   went wrong, how old the data is and when it goes on is said once for the page (status-line.tsx).
 */
export function Loaded<T>({
	q,
	empty,
	emptyText = t("Nothing here for this period yet."),
	skeleton,
	children,
}: {
	q: Query<T>;
	empty?: (d: T) => boolean;
	emptyText?: ReactNode;
	skeleton?: ReactNode;
	children: (d: T) => ReactNode;
}) {
	useReportBusy(q.supported && ((q.data === undefined && q.status !== "error") || q.refreshing));
	// Imported history only changes by an import, so a refresh there means new data is on its way;
	// remote sources refresh every few minutes and keep their note meanwhile.
	const { providerId } = useApp();
	const dataLocal = providerId === "local" || providerId === "demo";
	const { note, dim } = useUpdateNote(q);
	const box = useRef<HTMLDivElement>(null);
	useFill(q.supported && q.data === undefined && q.status !== "error", box);
	if (!q.supported) return null;
	let body: ReactNode;
	if (q.data === undefined)
		body =
			q.status === "error" ? (
				<p className="block-gap">
					<SrOnly>{t("not loaded")}</SrOnly>
				</p>
			) : (
				(skeleton ?? <div className="skeleton" />)
			);
	// An old "nothing here" while fresh data loads (right after an import) would contradict
	// the blocks that already have it, and one from another period says nothing about this one:
	// wait for the answer instead.
	else if (empty?.(q.data))
		body =
			q.old || (q.refreshing && dataLocal) ? (
				(skeleton ?? <div className="skeleton" />)
			) : (
				<p className="note">{emptyText}</p>
			);
	else
		body = (
			<Boundary>
				<div ref={box} className={dim ? "loaded is-old" : "loaded"} aria-busy={q.refreshing}>
					{children(q.data)}
				</div>
			</Boundary>
		);
	return (
		<>
			{body}
			{note}
		</>
	);
}

/**
 * Single choice from a few options: native radio buttons, styled as chips or
 * segments. One tab stop, arrow keys move and choose (APG radio group), the
 * chosen option shows a check mark so its state isn't carried by colour
 * alone (Material 3 filter chips and segmented buttons).
 * When a choice isn't available, the reason is visible text tied to the
 * group, not a tooltip only a mouse can reach.
 */
export function Choice<T extends string>({
	legend,
	hideLegend,
	value,
	options,
	onChange,
	variant,
	unavailable,
	className,
}: {
	legend: string;
	hideLegend?: boolean;
	value: T;
	options: { value: T; label: string; title?: string }[];
	onChange: (v: T) => void;
	variant: "chips" | "segmented";
	/** Options that can't be chosen right now, with the reason shown under the group. */
	unavailable?: { values: T[]; reason: string };
	className?: string;
}) {
	const name = useId();
	const whyId = `${name}-why`;
	return (
		<fieldset
			className={`choice is-${variant}${className ? ` ${className}` : ""}`}
			aria-describedby={unavailable ? whyId : undefined}
		>
			<legend className={hideLegend ? "sr-only" : "choice-legend"}>{legend}</legend>
			<span className="choice-options">
				{options.map((o) => {
					const off = unavailable?.values.includes(o.value) ?? false;
					return (
						<label key={o.value} className={`choice-opt${off ? " is-off" : ""}`}>
							<input
								type="radio"
								name={name}
								value={o.value}
								checked={o.value === value}
								disabled={off}
								onChange={() => onChange(o.value)}
							/>
							<span className="choice-face">
								{o.value === value && <Icon name="check" size={16} />}
								{o.label}
							</span>
						</label>
					);
				})}
			</span>
			{unavailable && (
				<span id={whyId} className="choice-why">
					{unavailable.reason}
				</span>
			)}
		</fieldset>
	);
}
