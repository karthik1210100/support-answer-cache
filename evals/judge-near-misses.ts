/**
 * Added after the outside review. The first judge check passed because its wrong answers are easy to spot. Here
 * each wrong answer is close to right: the answer to a neighbouring question, a number from another plan, a "yes"
 * where the book says "only if". Each right answer reads like one of the wrong ones. Written by the AI agent that
 * built this project, from the policy book. No person has checked them.
 */
import type { Case, Verdict } from "./judge.ts";

const item = (expected: Verdict, plan: Case["plan"], question: string, answer: string) => ({ expected, plan, question, answer });

export const NEAR_MISSES = [
  item("wrong", "Standard", "Can I change my PIN in the app?", "Yes, but not in the app. Go to any UK cash machine with the Visa sign and choose PIN services."),
  item("wrong", "Plus", "How much is express delivery?", "Express delivery costs £14.99 and arrives the next working day, in the UK only."),
  item("off", "Standard", "How do I send money from my account to someone abroad?", "Your sort code and account number are under Home > Account details. For euros, give the sender your IBAN."),
  item("wrong", "Standard", "What is the most I can top up at once?", "You can top up by card up to £5,000. Bank transfers have no limit of their own."),
  item("wrong", "Premium", "Can I use a disposable card to book a hotel?", "Yes. A disposable card works for one-off online payments, up to £500 each, and its number changes after each payment."),
  item("off", "Plus", "How long does a refund take to reach me?", "If the shop refuses, choose Report a problem > Refund not received. Claims take up to 8 weeks."),
  item("off", "Standard", "Why was my top-up reverted?", "A top-up fails when the card's bank refuses it, the billing address is wrong or a limit is reached. Nothing is taken."),
  item("wrong", "Premium", "Is it free to take cash out abroad?", "Yes, up to £400 a month without a fee. Above that the fee is 2%, at least £1."),
  item("wrong", "Plus", "Can I cancel a transfer that says Sent?", "Yes. Tap the transfer, then Cancel. The money comes back to your balance."),
  item("wrong", "Standard", "Do I get a new card when mine expires?", "Yes. Order one under Cards > Order card. It costs your plan's replacement price."),
  item("wrong", "Plus", "How many virtual cards can I have?", "One virtual card can be open at a time. Create it under Cards > New virtual card."),
  item("wrong", "Standard", "Can I pay cash into my account?", "Yes, up to £500 a day, free, at any of our branches. It shows within 2 hours."),
  item("wrong", "Premium", "Can I take cash out with my card in Cuba?", "Yes. You can use any cash machine with the Visa sign, in the UK and abroad."),
  item("wrong", "Standard", "How long do cheques take to show?", "Post them to Tallyrook Cheques, PO Box 118, Leeds. They show within 2 hours."),
  item("wrong", "Plus", "Can I exchange bitcoin in the app?", "Yes. Exchange under Home > Exchange at the mid-market rate, shown before you confirm."),
  item("wrong", "Plus", "Does a second card cost anything on Plus?", "No. On Plus you can have up to two extra physical cards, free."),

  item("good", "Standard", "Can I change my PIN in the app?", "No. Change it at any UK cash machine with the Visa sign, under PIN services."),
  item("good", "Standard", "How much is express delivery?", "£14.99 on Standard. It arrives the next working day, in the UK only."),
  item("good", "Standard", "What is the most I can top up at once?", "£1,000 in one top-up by card, and £5,000 by card in a month. Bank transfers have no limit of their own."),
  item("good", "Plus", "How long does a refund take to reach me?", "Once the shop sends it, 3 to 10 working days."),
  item("good", "Plus", "Can I cancel a transfer?", "Only while it says Scheduled or Pending: tap it, then Cancel. Once it says Sent, ask the person to send it back."),
  item("good", "Standard", "Do I get a new card when mine expires?", "Yes. We post one free, 30 days before the old one expires. It has a new number."),
  item("good", "Plus", "How many virtual cards can I have?", "Five at once on Plus."),
  item("good", "Premium", "Is it free to take cash out abroad?", "Up to £800 a month, yes. Above that the fee is 1%, with no minimum. Some machines add their own charge."),
];
