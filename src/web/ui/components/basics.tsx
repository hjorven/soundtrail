/**
 * Building blocks every page uses. Visual rules come from the brand book; interaction
 * rules follow established patterns (WAI-ARIA APG, GOV.UK, Material 3, Apple HIG).
 * Comments say which, where it isn't obvious.
 */
import { Component, type CSSProperties, type ReactNode, useId } from "react";
import { useApp } from "../../../app/state";
import { LANG, t } from "../../../shared/i18n/i18n";
import { errorText, type Query, useReportBusy } from "../data";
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
	return (
		<section className="shelf" aria-label={title}>
			<div className="shelf-head">
				<h2>{title}</h2>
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
			{children}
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
 * - First load: a static placeholder the size of the content (no shimmer).
 * - Refreshing: the old data stays; "Updating" is real text beside it.
 * - Errors go into a status region that exists before the message does
 *   (WCAG ARIA22), so screen readers announce them.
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
	if (!q.supported) return null;
	const err =
		q.status === "error" || q.error !== undefined ? (
			<>
				{q.data !== undefined && t("Showing older data. ")}
				{errorText(q.error)}{" "}
				<button type="button" className="link" onClick={q.retry}>
					{t("Retry")}
				</button>
			</>
		) : null;
	let body: ReactNode;
	if (q.data === undefined) body = q.status === "error" ? null : (skeleton ?? <div className="skeleton" />);
	// An old "nothing here" while fresh data loads (right after an import) would contradict
	// the blocks that already have it: wait for the answer instead.
	else if (empty?.(q.data))
		body = q.refreshing && dataLocal ? (skeleton ?? <div className="skeleton" />) : <p className="note">{emptyText}</p>;
	else
		body = (
			<Boundary>
				<div className="loaded" aria-busy={q.refreshing}>
					{q.refreshing && (
						<span className="updating" aria-hidden="true">
							{t("Updating")}
						</span>
					)}
					{children(q.data)}
				</div>
			</Boundary>
		);
	return (
		<>
			{body}
			<div className={err ? "note is-error" : "sr-only"} role="status">
				{err}
			</div>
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
