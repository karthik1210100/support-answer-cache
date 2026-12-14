import type { Summary } from "../src/ledger.ts";
import type { PageData } from "./build.ts";

type Live = PageData & { period: Summary & { live: boolean; down?: boolean } };
const data: Partial<Live> & Pick<Live, "period"> = await (await fetch("data.json")).json();
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Builds an element. Text always goes in as text, never as HTML: questions are written by strangers. */
function el(tag: string, attributes: Record<string, string> = {}, ...children: (Node | string)[]) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}
const count = (n: number) => n.toLocaleString("en-GB");
const percent = (part: number, whole: number) => `${whole ? ((100 * part) / whole).toFixed(1) : "0.0"}%`;
const seconds = (ms: number) => (ms < 100 ? "under a tenth of a second" : `${(ms / 1000).toFixed(1)} seconds`);
const MONTH = 400_000;
const monthly = (usd: number, questions: number) => `$${count(Math.ceil((usd / questions) * MONTH))}`;

function account({ period, waits }: Live) {
  const { questions, bySource } = period;
  $("period").textContent = period.down ? "Live: the store of saved answers cannot be reached. Customers still get answers, all from the AI model."
    : period.live ? questions ? `Live: the last ${count(questions)} questions` : "Live: no questions yet"
    : `Test run: ${count(questions)} questions in a row, starting with nothing saved`;
  const rows: [string, number][] = [
    ["Saved answer, same question", bySource["same question"] + bySource["same moment"]],
    ["Saved answer, similar question", bySource["similar question"]],
    ["The customer's own earlier answer", bySource["own answer"]],
    ["The AI model, as a new answer", bySource.model],
  ];
  $("sources").replaceChildren(...rows.map(([name, n]) => el("tr", {}, el("th", { scope: "row" }, name), el("td", {}, count(n)), el("td", {}, percent(n, questions)))));
  if (!questions) return;
  const facts = [
    ["Bill for 400,000 questions a month", `${monthly(period.costUsd, questions)}, against ${monthly(period.withoutUsd, questions)} with no saved answers`],
    ...(period.live ? [] : [["With no caching of any kind", `${monthly(period.noCachingUsd, questions)}. The AI provider's own caching of the long policy text makes most of the difference`]]),
    ["Half of the customers wait at most", period.live ? seconds(period.p50) : `${seconds(period.p50)}, was ${seconds(waits.before.p50)}`],
    ["19 in 20 wait at most", period.live ? seconds(period.p95) : `${seconds(period.p95)}, was ${seconds(waits.before.p95)}`],
  ];
  $("facts").replaceChildren(...facts.flatMap(([term, value]) => [el("dt", {}, term!), el("dd", {}, value!)]));
}

const SHOWN = 3;

function dial({ floors, floor: current }: Live) {
  const input = $<HTMLInputElement>("floor"), total = count(floors[0]!.questions);
  const reused = chart("Reused answers", `of ${total} questions`, floors.map((f) => f.reused), "reuse");
  const wrong = chart("Reused answers that did not fit", `of ${total} questions`, floors.map((f) => f.wrong.length), "wrong");
  $("charts").replaceChildren(reused.figure, wrong.figure);
  for (const { plot } of [reused, wrong]) {
    const move = (event: PointerEvent) => {
      if (event.type === "pointermove" && !event.buttons) return;
      const box = plot.getBoundingClientRect();
      const index = Math.round((((event.clientX - box.left) / box.width) * WIDTH - LEFT) / STEP);
      input.value = String(80 + Math.max(0, Math.min(floors.length - 1, index)));
      show();
    };
    plot.addEventListener("pointerdown", move);
    plot.addEventListener("pointermove", move);
  }
  $("floors-table").replaceChildren(
    el("thead", {}, el("tr", {}, ...["At least this alike", "Reused", "Did not fit", "Bill a month"].map((h) => el("th", { scope: "col" }, h)))),
    el("tbody", {}, ...floors.map((f) => el("tr", {}, el("th", { scope: "row" }, `${Math.round(f.floor * 100)}%`),
      ...[count(f.reused), count(f.wrong.length), monthly(f.costUsd, f.questions)].map((v) => el("td", {}, v))))),
  );

  let all = false;
  function show() {
    const index = Number(input.value) - 80, f = floors[index]!;
    $("floor-value").textContent = `${input.value}%`;
    input.setAttribute("aria-valuetext", `${input.value}% alike`);
    $("reading").replaceChildren(
      `Of ${total} questions, `, el("strong", {}, count(f.reused)), " get a saved answer and ",
      el("strong", { class: f.wrong.length ? "bad" : "" }, count(f.wrong.length)), ` of those ${f.wrong.length === 1 ? "does" : "do"} not fit. The bill is `,
      el("strong", {}, monthly(f.costUsd, f.questions)), ` a month, against ${monthly(f.prefixOnlyUsd, f.questions)} with no saved answers.`,
      f.floor === current ? " This is the setting in use." : "",
    );
    reused.mark(index);
    wrong.mark(index);
    $("wrong-title").textContent = f.wrong.length ? `Wrong answers at ${input.value}%` : `No wrong answers found at ${input.value}%`;
    $("sample").textContent = `${f.similar.bad} of the ${f.similar.served} answers given to a similar question did not fit. From this few, the true rate could be as high as ${(Math.ceil(1000 * f.similar.upper - 1e-9) / 10).toFixed(1)}%.`;
    $("wrong").replaceChildren(...f.wrong.slice(0, all ? undefined : SHOWN).map(entry));
    // The button stays where it is and changes its words, so keyboard focus is not lost.
    $("more").hidden = f.wrong.length <= SHOWN;
    $("more").textContent = all ? "Show fewer" : `Show all ${f.wrong.length}`;
    $("more").setAttribute("aria-expanded", String(all));
  }
  input.value = String(Math.round(current * 100));
  input.addEventListener("input", () => { all = false; show(); });
  $("more").addEventListener("click", () => { all = !all; show(); });
  show();
}

/** The judge's second reading, at the setting in use only. The pass mark was set on the first reading. */
function second({ second, floor }: Live) {
  const upper = (Math.ceil(1000 * second.upper - 1e-9) / 10).toFixed(1);
  $("second-text").textContent = `The judge read the ${second.read} answers given to a similar question at ${Math.round(floor * 100)}% once more, with more effort. `
    + `This time it marked ${second.bad} as not fitting, so the true rate could be as high as ${upper}%. The pass mark was decided before the results, on the first reading, so the result above stays with that one. `
    + (second.onlyHere.length ? "Only the second reading marked these:" : "");
  $("second-wrong").replaceChildren(...second.onlyHere.map(entry));
}

function entry(w: Live["floors"][number]["wrong"][number]) {
  return el("li", {}, el("dl", {},
    el("dt", {}, "A customer asked"), el("dd", {}, `“${w.asked}”`),
    el("dt", {}, "They got the saved answer to"), el("dd", {}, w.matched === w.asked ? "the same words, from another customer" : `“${w.matched}”`),
    el("dt", {}, "Which said"), el("dd", {}, w.answer),
    el("dt", {}, "Why it does not fit"), el("dd", { class: "why" }, w.reason)));
}

const WIDTH = 320, HEIGHT = 150, LEFT = 34, RIGHT = 12, TOP = 14, BOTTOM = 24, STEP = (WIDTH - LEFT - RIGHT) / 19;

function svg(tag: string, attributes: Record<string, string | number>, text = "") {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  node.textContent = text;
  return node;
}

/** One line over the 20 settings, with a marker that follows the dial. */
function chart(title: string, unit: string, values: number[], kind: string) {
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200].find((s) => Math.max(...values) / s <= 4)!;
  const top = Math.max(step, Math.ceil(Math.max(...values) / step) * step);
  const x = (i: number) => LEFT + i * STEP, y = (v: number) => TOP + (1 - v / top) * (HEIGHT - TOP - BOTTOM);
  const plot = svg("svg", { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, role: "img", "aria-label": `${title}, ${unit}: ${values[0]} at 80% alike, falling to ${values.at(-1)} at 99%` });
  for (let v = 0; v <= top; v += step) {
    plot.append(svg("line", { x1: LEFT, x2: WIDTH - RIGHT, y1: y(v), y2: y(v), class: "grid" }), svg("text", { x: LEFT - 6, y: y(v) + 4, "text-anchor": "end" }, String(v)));
  }
  for (const i of [0, 5, 10, 15, 19]) plot.append(svg("text", { x: x(i), y: HEIGHT - 6, "text-anchor": "middle" }, `${80 + i}%`));
  const rule = svg("line", { y1: TOP, y2: HEIGHT - BOTTOM, class: "rule" }), dot = svg("circle", { r: 5, class: `dot ${kind}` }), label = svg("text", { class: "value" });
  plot.append(rule, svg("polyline", { points: values.map((v, i) => `${x(i)},${y(v)}`).join(" "), class: `line ${kind}` }), dot, label);
  return {
    plot, figure: el("figure", {}, el("figcaption", {}, el("strong", {}, title), ` ${unit}`), plot),
    mark(i: number) {
      rule.setAttribute("x1", String(x(i)));
      rule.setAttribute("x2", String(x(i)));
      dot.setAttribute("cx", String(x(i)));
      dot.setAttribute("cy", String(y(values[i]!)));
      label.textContent = String(values[i]);
      label.setAttribute("x", String(x(i) + (i > 15 ? -9 : 9)));
      label.setAttribute("y", String(Math.max(TOP + 4, y(values[i]!) - 7)));
      label.setAttribute("text-anchor", i > 15 ? "end" : "start");
    },
  };
}

function trap({ naive }: Live) {
  const { example } = naive;
  $("trap-text").textContent = `A simpler cache saves every answer under the question and nothing else. We ran one on the same ${count(naive.questions)} questions. `
    + `Reusing answers only for the same words, ${count(naive.identical)} answers written from another customer's records were sent out. Reusing them for similar questions too, as this cache does, ${count(naive.fromRecords)} were, to ${count(naive.customers)} customers. One of them:`;
  $("trap-example").replaceChildren(el("dl", {},
    el("dt", {}, `${example.asker} asked`), el("dd", {}, `“${example.asked}”`),
    el("dt", {}, `and was sent the answer written for ${example.owner}`), el("dd", { class: "why" }, example.answer)));
}

account(data as Live);
// The live server has no test results until `bun run demo` has built them.
if (data.floors) { dial(data as Live); second(data as Live); trap(data as Live); } else { $("dial-section").hidden = true; $("trap-section").hidden = true; }
export {};
