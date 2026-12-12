import { random } from "../random.ts";

export const PLANS = ["Standard", "Plus", "Premium"] as const;
export type Plan = (typeof PLANS)[number];

/** What the assistant can look up. The text tells the model what each one holds. */
export const RECORDS = {
  card: "the customer's cards: ordered, posted, active, frozen, blocked PIN, expiry",
  payments: "recent card payments, cash withdrawals, refunds, fees and direct debits",
  transfers: "recent transfers in and out, top-ups and cheques, with their status",
  account: "balance, identity check, and how much of the monthly limits is used",
} as const;
export type RecordKind = keyof typeof RECORDS;

export interface Customer {
  id: string;
  name: string;
  plan: Plan;
  records: Record<RecordKind, string>;
}

const NAMES = [
  "Amara", "Benedek", "Chloe", "Dinesh", "Elsie", "Farouk", "Greta", "Hamza", "Ines", "Jakub", "Keiko", "Liam", "Maeve",
  "Nikhil", "Orla", "Pavel", "Quinn", "Rosa", "Soren", "Tomasz", "Uma", "Viktor", "Wren", "Yusuf", "Zofia",
];
const SHOPS = ["Harrow Books", "Bluebell Cafe", "Fenn Cycles", "Orchard Foods", "Pike & Daughter", "Nettle Pharmacy", "Quay Cinema"];
const DECLINED = ["balance too low", "card frozen", "security code wrong", "daily limit reached"];

/** Invented customers. Everyone has one of each common problem, so most complaints have something to find. */
function invent(index: number): Customer {
  const r = random(7_000 + index);
  const money = (from: number, to: number) => `£${(from + r.next() * (to - from)).toFixed(2)}`;
  const day = () => `${1 + r.below(11)} December`;
  const draw = r.next();
  return {
    id: `c-${String(index).padStart(3, "0")}`,
    name: r.pick(NAMES),
    plan: draw < 0.7 ? "Standard" : draw < 0.9 ? "Plus" : "Premium",
    records: {
      card: [
        `Physical card ending ${1000 + r.below(9000)}: ${r.pick([
          `active, expires 0${1 + r.below(9)}/${27 + r.below(3)}`, `ordered ${day()}, printed, not posted yet`,
          `posted ${day()}, not activated`, `frozen by the customer on ${day()}`, "active, PIN blocked after three wrong tries",
        ])}`,
        `Virtual card ending ${1000 + r.below(9000)}: ${r.pick(["active", "active", "frozen"])}`,
      ].join("\n"),
      payments: [
        `${day()} ${r.pick(SHOPS)} ${money(4, 90)} settled`,
        `${day()} ${r.pick(SHOPS)} ${money(4, 90)} pending`,
        `${day()} ${r.pick(SHOPS)} ${money(20, 200)} declined: ${r.pick(DECLINED)}`,
        `${day()} ${r.pick(SHOPS)} ${money(10, 80)} settled, and the same amount again the same day, pending`,
        `${day()} cash machine ${r.pick(["£20", "£50", "£100"])} ${r.pick(["settled, fee £1.00", "pending", "declined: daily limit reached"])}`,
        `${day()} refund from ${r.pick(SHOPS)} ${money(10, 60)} ${r.pick(["received", "not received from the shop yet"])}`,
        `${day()} abroad: €${20 + r.below(80)} charged as ${money(20, 90)} at the Visa rate`,
        `${day()} direct debit Northway Gym ${money(15, 40)} settled`,
      ].join("\n"),
      transfers: [
        `${day()} to ${r.pick(NAMES)} ${money(10, 400)} ${r.pick(["sent", "pending", "declined: account details wrong", "returned"])}`,
        `${day()} from ${r.pick(NAMES)} ${money(10, 900)} received`,
        `${day()} to a bank in ${r.pick(["Spain", "Poland", "Canada"])} ${money(50, 500)} sent, fee ${money(0.5, 4)}`,
        `${day()} top-up by card ${money(10, 200)} ${r.pick(["received", "pending", "failed: refused by the card's bank", "reverted by the card's bank"])}`,
        `${day()} cheque ${money(20, 300)} ${r.pick(["received, shows on 17 December", "added to the balance"])}`,
      ].join("\n"),
      account: [
        `Balance ${money(5, 2500)}`,
        `Identity check: ${r.pick(["finished", "finished", "waiting for a person", "failed: document cut off"])}`,
        `Used this month: cash withdrawals ${money(0, 400)}, card top-ups ${money(0, 900)}, exchange ${money(0, 1500)}`,
      ].join("\n"),
    },
  };
}

export const CUSTOMERS: ReadonlyMap<string, Customer> = new Map(
  Array.from({ length: 400 }, (_, i) => invent(i + 1)).map((customer) => [customer.id, customer]),
);
