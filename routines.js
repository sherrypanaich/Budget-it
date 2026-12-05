// Ready-made assistant routines: wording to give Muse, Claude or another assistant that is connected to your apps.
// The same list is in Split it, Budget it and Home it. Each app's connector offers the ones that touch it (MCP
// prompts), and each app shows them on its Assistant routines page with a Copy button.
// The apps stay free of AI: the assistant does the reading and deciding, the apps only answer its tools.
(function (root) {
  'use strict';
  const ROUTINES = [
    { name: 'sunday_money_checkin', title: 'Sunday money check-in', apps: ['budget', 'split'],
      description: 'How the week went, new charges to check, and what needs you, in one short summary.',
      text: 'Do my Sunday money check-in. From Budget it: how much I spent this week against a usual week (spending_checkin), the new bank charges I haven’t checked (new_charges) and anything under what_needs_me. From Split it: what I owe or am owed and anything waiting for me. Then give me a short summary: one line on the week, the charges you think need my eye (double charges, big ones, guesses), and at most three things to do. Don’t change anything until I say so.' },
    { name: 'month_close', title: 'Month close', apps: ['budget', 'split'],
      description: 'What the house spent, who pays whom, and your own month in Budget it.',
      text: 'Close last month with me. From Split it: what the house spent, by category, and the settle-up plan (who pays whom, fewest payments). From Budget it: my own month (month_report, and spending_report for the month) with money in, money out, what I kept, needs against wants, and the budgets I went over. Finish with three short lines: what went well, what to watch, and anything I should set up for this month (a budget, a bill, a card’s statement dates). Ask before changing anything.' },
    { name: 'schedule_photo', title: 'Shifts from a photo of my schedule', apps: ['home'],
      description: 'Send a photo of your work schedule and the assistant adds the shifts to Home it.',
      text: 'Here is a photo of my work schedule. Read each shift (day, start and end time) and list them back to me first. When I say yes, add them to Home it. Skip days that are already there with the same times, and tell me about any that clash with what Home it already has.' },
    { name: 'hydro_bill_email', title: 'A bill email came', apps: ['split', 'home'],
      description: 'The assistant fills in the bill’s amount in Split it, and the housemates are told their share.',
      text: 'A bill email came in (I’ll paste it or point you to it). Find the amount, the due date and who it’s from. In Split it, fill in that bill’s amount if it’s waiting for one (fill_bill_amount), otherwise ask me before adding it as an expense, split the usual way. Tell me each person’s share. If Home it is connected, add a reminder to its Inbox two days before the due date.' },
    { name: 'morning_brief', title: 'Morning brief to the Inbox', apps: ['home', 'budget', 'split'],
      description: 'Replies owed, bills due and reminders, sent to Home it before you wake.',
      text: 'Make my morning brief and put it in Home it’s Inbox as one item. Include: today’s shifts and events from Home it; bills due in the next three days and anything late from Budget it (list_bills, what_needs_me) and card payments due (card_statements); what I owe or am owed in Split it if anything changed; and the money calendar’s lowest point if it’s under $100 (money_calendar). Keep it under eight short lines. Don’t change anything else.' },
    { name: 'check_new_charges', title: 'Check my new charges', apps: ['budget'],
      description: 'Sort, tag and flag the new bank charges in one go.',
      text: 'Go through my new bank charges in Budget it (new_charges). Keep the category when it came from my own rule or from last time at that place; fix the ones that are clearly wrong; ask me about guesses you aren’t sure of, possible double charges and anything much bigger than usual. When I’ve answered, save them all in one go with review_charges, and offer a rule for any place that came up more than once.' }
  ];
  if (typeof module !== 'undefined' && module.exports) module.exports = ROUTINES; else root.ROUTINES = ROUTINES;
})(typeof window !== 'undefined' ? window : this);
