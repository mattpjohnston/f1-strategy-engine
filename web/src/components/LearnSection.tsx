import * as stylex from "@stylexjs/stylex";
import { createSignal, For } from "solid-js";
import { LEARN_CHAPTERS } from "../data/stories";
import { tokens } from "../styles/tokens.stylex";

const styles = stylex.create({
  section: {
    maxWidth: "1440px",
    margin: "0 auto",
    padding: "24px 28px 48px",
    display: "flex",
    flexDirection: "column",
    gap: "14px",
    "@media (max-width: 720px)": {
      padding: "16px 16px 36px",
    },
  },
  header: {
    padding: "16px 18px",
    borderRadius: "4px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgSurface,
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "12px",
  },
  h2: {
    margin: 0,
    fontFamily: "var(--font-display)",
    fontSize: "26px",
    fontWeight: 800,
    color: tokens.textPrimary,
  },
  sub: {
    margin: "4px 0 0",
    fontSize: "13px",
    color: tokens.textMuted,
  },
  toggleBtn: {
    padding: "7px 12px",
    borderRadius: "3px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgElevated,
    color: tokens.textPrimary,
    fontSize: "13px",
    fontWeight: 600,
    cursor: "pointer",
  },
  chapter: {
    borderRadius: "4px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgSurface,
    overflow: "hidden",
  },
  summary: {
    padding: "14px 16px",
    cursor: "pointer",
    fontWeight: 700,
    fontSize: "15px",
    color: tokens.textPrimary,
    listStyle: "none",
  },
  lead: {
    display: "block",
    marginTop: "4px",
    fontWeight: 400,
    fontSize: "13px",
    color: tokens.textMuted,
  },
  body: {
    padding: "0 16px 16px",
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
    gap: "10px",
    borderTopWidth: "1px",
    borderTopStyle: "solid",
    borderTopColor: tokens.borderSubtle,
    paddingTop: "12px",
  },
  block: {
    padding: "10px 12px",
    borderRadius: "8px",
    backgroundColor: tokens.bgPanel,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
  },
  blockLabel: {
    display: "block",
    fontSize: "11px",
    textTransform: "uppercase",
    letterSpacing: "0.05em",
    color: tokens.accentCyan,
    marginBottom: "4px",
  },
  blockText: {
    margin: 0,
    fontSize: "13px",
    lineHeight: 1.48,
    color: tokens.textPrimary,
  },
});

export function LearnSection() {
  const [openMap, setOpenMap] = createSignal<Record<string, boolean>>({
    [LEARN_CHAPTERS[0].id]: true,
  });

  const allOpen = () => LEARN_CHAPTERS.every((c) => Boolean(openMap()[c.id]));

  const toggleAll = () => {
    const nextState = !allOpen();
    const updated: Record<string, boolean> = {};
    for (const ch of LEARN_CHAPTERS) {
      updated[ch.id] = nextState;
    }
    setOpenMap(updated);
  };

  return (
    <section
      id="learn-section"
      {...stylex.attrs(styles.section)}
      aria-label="First-principles strategy guide"
    >
      <div {...stylex.attrs(styles.header)}>
        <div>
          <h2 {...stylex.attrs(styles.h2)}>
            Learn: How causal race strategy works from first principles
          </h2>
          <p {...stylex.attrs(styles.sub)}>
            Five concise chapters connecting live Bahrain, Silverstone, Madrid, and Mexico City
            numbers to probabilistic modeling, calibration, and Common Random Numbers.
          </p>
        </div>
        <button
          type="button"
          id="btn-toggle-all-learn"
          {...stylex.attrs(styles.toggleBtn)}
          aria-expanded={allOpen() ? "true" : "false"}
          onClick={toggleAll}
        >
          {allOpen() ? "Collapse all chapters" : "Expand all chapters"}
        </button>
      </div>

      <div id="learn-chapters">
        <For each={LEARN_CHAPTERS}>
          {(ch) => (
            <details
              class="learn-chapter"
              {...stylex.attrs(styles.chapter)}
              open={Boolean(openMap()[ch.id])}
              onToggle={(ev) => {
                const isOpen = ev.currentTarget.open;
                setOpenMap((prev) => ({ ...prev, [ch.id]: isOpen }));
              }}
            >
              <summary {...stylex.attrs(styles.summary)}>
                <span>{ch.title}</span>
                <span {...stylex.attrs(styles.lead)}>{ch.lead}</span>
              </summary>
              <div {...stylex.attrs(styles.body)}>
                <div {...stylex.attrs(styles.block)}>
                  <strong {...stylex.attrs(styles.blockLabel)}>Core intuition</strong>
                  <p {...stylex.attrs(styles.blockText)}>{ch.intuition}</p>
                </div>
                <div {...stylex.attrs(styles.block)}>
                  <strong {...stylex.attrs(styles.blockLabel)}>F1 telemetry moment</strong>
                  <p {...stylex.attrs(styles.blockText)}>{ch.f1Moment}</p>
                </div>
                <div {...stylex.attrs(styles.block)}>
                  <strong {...stylex.attrs(styles.blockLabel)}>The simple math</strong>
                  <p {...stylex.attrs(styles.blockText)}>{ch.simpleMath}</p>
                </div>
                <div {...stylex.attrs(styles.block)}>
                  <strong {...stylex.attrs(styles.blockLabel)}>Where naive pipelines fail</strong>
                  <p {...stylex.attrs(styles.blockText)}>{ch.naiveFailure}</p>
                </div>
                <div {...stylex.attrs(styles.block)}>
                  <strong {...stylex.attrs(styles.blockLabel)}>86-race proof</strong>
                  <p {...stylex.attrs(styles.blockText)}>{ch.proof86}</p>
                </div>
              </div>
            </details>
          )}
        </For>
      </div>
    </section>
  );
}
