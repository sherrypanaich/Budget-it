# What's new in Budget it

## v1.14.0 · December 13, 2026

**Room, trials and tax time.** Your TFSA, RRSP and FHSA room, bank files, free trials, a tax-time page, pay that follows your shifts, and points and streaks.

### New
- **TFSA, RRSP and FHSA room.** Type each one's room once, from CRA My Account, and pick which account it is. Plans shows what went in since then and the room left, and Needs you warns when you go over. A TFSA withdrawal is shown as room that comes back on January 1. In January you're reminded to type the new year's room, and two weeks before the RRSP deadline (March 1, 2027 for 2026) you're told how much room is left. Money in or out at a bank Budget it can't see can be added by hand. Budget it only counts: it gives no tax advice.
- **Bank files (OFX and QFX).** Import the file most banks offer for Quicken or Money, as well as CSV. Each line carries the bank's own number, so the same file twice adds nothing, and the file's balance updates the account. A bank you disconnected from Plaid (to save a connection you rarely use) can keep going from its file: "Import its bank file" on the account, and lines Plaid already sent aren't added again.
- **Free trials.** Add a trial with the day it ends and what it costs after. A reminder comes two days before, and it shows under Plans until a week after it ends.
- **Yearly renewals two weeks ahead.** A bill that comes once a year shows in Needs you two weeks before it renews, with a phone notification then and the day before.
- **Tax time.** Ready-made tags #medical, #donation and #work. Plans, Tags and trips, Tax time totals each for a year with how many have a receipt, lists charges that look like one but aren't tagged (pharmacy and dentist charges, gifts to charities) with Tag it and No, and downloads the year as a CSV. It totals; it doesn't say what you can claim.
- **Pay that changes.** Budgets can plan with the pay you typed, last month's real pay, or your lowest month of the last three, and shows the last three months. When a paycheque comes in $20 (and 3%) or more off your usual, Needs you says "This pay was $140 less than your usual".
- **Your shifts predict your next pay (with Home it).** Home it sends the hours you work. Budget it learns how many days pay comes after the hours and your take-home per hour from your last paycheques, and the money calendar adds the next pay from your hours ("from 61.5 hours of shifts"). When pay lands off from your hours, Needs you says so: "This pay was $60 less than your hours say".
- **Tax pot for driving money (with Drive it).** Drive it sends what to set aside from each week's driving pay. It goes into a goal, "Tax for driving 2027", and safe to spend holds back what you haven't moved yet.
- **Paid back in one tap (with Split it).** When a housemate's e-Transfer comes in and Split it has their payment waiting, or they owe you, Needs you asks "Jo paid you back $40?". Yes confirms or records it in Split it and counts it as paid back, not income. Payments Split it already showed are asked the same way.
- **Points and streaks.** Plain numbers on Home: 10 points for each week under your budgets, 10 for each move to savings, 1 for each charge sorted, 20 for each month every bill was paid. Streaks for weeks under budget, weeks never short before payday, and months every bill was paid. Home it can show them too. Turn them off in Settings, Saving.
- **For your assistant:** registered_room, set_registered_room, add_trial, remove_trial, tax_summary, my_points, and tax_pot and expect_pay for Drive it and Home it. split_it_matches lists e-Transfers to confirm in Split it.

## v1.12.0 · December 11, 2026

**Bills you can read at a glance.** What is left to pay in three groups, and two columns on your laptop.

### Improved
- **Trends says it in words.** When more money came back in a category than went out that month, the page says so instead of "down 166%".
- **Plans: Cards to pay, Bills, Subscriptions.** What is left to pay this month sits in three groups, each with its total. Paid ones fold away under them ("3 paid"), so the list is what still needs money.
- **All your cards are there.** Every credit card that owes money is under Cards to pay. A card with no statement day yet shows what is owing now and asks for the day, instead of being left out.
- **Two columns on a small laptop.** A 14-inch laptop shows a page 960 wide, and every page there was one stretched column with the amount far from its name. From 880 wide, every page is two phone-wide columns: bills beside the calendar and goals, accounts beside the chart.
- **Needs you is calmer.** A budget that is over or nearly used is no longer listed: there is nothing to do about it, and Budgets shows it.
- **Budgets:** the long wall of categories without a budget folds into one line, "Budget another category".
- A bill no longer says "Added by you".

## v1.11.2 · December 11, 2026

**Card payment days add up.** A card payment counts once while it travels between chequing and the card, pay and refunds land in the right place, your assistant hears the whole answer, and cards read like cards.

### Fixed
- **A card payment counts once while it is on its way.** American Express takes a pre-authorized payment off the card two to four days before it leaves chequing. For those days the card looked paid while the money was still in chequing, so safe to spend and the money calendar were too high by the whole payment. It now counts as a payment leaving chequing until chequing shows it. When chequing pays first and the card shows it days later, the payment was counted twice; the card now counts as paid, and its statement is no longer reminded or called late. Only a payment like the ones before it counts (the same card, paid from the same chequing line), so a refund or a payment from another bank is left alone.
- **Your assistant hears the whole answer.** Some assistants, Claude among them, read only the numbers of an answer when it has numbers, so they never saw the sentence that came with them. A card with no statement dates was in the sentence only, so the assistant was told there were no cards at all. Every answer with numbers now carries its sentence first.
- **Cards with no statement dates are in the numbers too**, so an assistant can offer to set them.
- **Pay is pay, and a refund is a refund.** A paycheque the bank filed as a transfer ("... - Direct deposit") counted as a transfer, so that month's income was short by the whole cheque, and pay day could be missed. Money back from a store you bought from counted as income, so it looked like pay while the purchase stayed in full under Shopping. Pay now counts as income, and a refund goes back under what you bought, for what comes in from now on and for the last 120 days. Money from a person (an e-Transfer), card payments, interest, gig pay from a place you also order from (it has to come back to the account you paid with to be a refund), and anything you put in a category yourself or have a rule for are left as they are.
- **A month when more came back than went out reads right.** When money back in a category (a deposit returned, a big refund) was more than what went out that month, the month report said "Home & bills -140%" and the summary "-$120.00". They now say "$120.00 more came back than went out".
- **Below zero, safe to spend says so plainly.** With more due before payday than there is in chequing, an assistant heard "-$300.00, about $0.00 a day" in safe to spend and the spending check-in. It now hears "nothing, $300.00 short of what is due before then".

### Improved
- **Cards read like cards.** An American Express card that the bank names after the card holder ("Jane Doe -40213") reads "American Express", and a card the bank calls "VISA CAD" reads "CIBC Visa". A name you typed yourself is kept. The new names show after the bank's next update.
- **Safe to spend tells your assistant what it is made of:** chequing, what the cards take, and the bills before payday.
- **Two cards from one bank stay apart.** When two cards would read the same (two American Express cards), each keeps its last four digits after the name.
- **When a bank last updated, in your own time.** Your assistant hears "today at 2:41 PM" instead of a time in UTC.

## v1.11.1 · December 11, 2026

**Bills you can trust.** A loan paid early counts as paid, takeout is no longer a bill, and a bill your assistant added says so.

### New
- **Mark a bill paid by hand.** Paid Rogers by phone and the bank hasn't shown it yet? Your assistant can mark the bill paid now (mark_bill_paid), so it leaves your reminders and safe to spend. When the charge comes in it counts as the same payment, not a second one.

### Fixed
- **A bill every 2 weeks paid a few days early is paid.** The car loan due on the 21st and sent on the 19th stayed "due in 2 days". The reminder still came the evening before, and safe to spend held the money back a second time. Sent 5 days early, it read late after the due day. A payment now counts for the due day it is nearest to, up to 6 days early (3 for a weekly bill).
- **Takeout isn't a bill.** Pizza bought twice on about the same day of the month showed among your bills, was held back in safe to spend and got a reminder. Outside Home & bills, Streaming & apps, Fitness, Education and Fees, a charge now has to be a known subscription, or the same price for three months or more, before it counts as a bill.
- **A bill an assistant added says who added it.** Bills Muse added read "Added by you". A bill added through an assistant now keeps the assistant's name, for example "Added by Muse". Bills added before this update have no record of who added them.
- **Pay split in two is one payday.** Pay that lands partly in chequing and partly in savings read "about $1,000" for $2,000 every 2 weeks, and the money calendar added half of it. Pay now reads the whole amount, and the money calendar adds the part that lands in chequing.
- **Pay that comes early for a holiday keeps its day.** Pay every 2 weeks on Fridays that came on the Thursday before Christmas moved every payday after it to Thursdays, so the next one read late on the Friday. Paydays now keep the day most of the last three came on.
- **A return on a card isn't a card payment.** A $59.99 return at Winners on the card and a $59.99 e-Transfer for a gift from chequing the same week became one transfer, so both dropped out of spending. Money back from a place you bought from on that card now stays a return.
- **A new budget starts fresh.** A budget set with rollover took last month's leftover as if it had a budget then ($500 for groceries read $900), and one with "carry overspending" took last month's spending off (dining set to $300 read $0). The month a budget is set has nothing carried in; the month after rolls over as before.
- **How the month ends, on its last day.** Asked on Dec 31, it counted the next six weeks instead, with January's and February's rent, and said chequing would end the month below zero. It now answers for today, with rent on the 1st still taken out of what is free before the next pay.
- **Rent you share is still a bill.** After December's rent went to Split it and only your third of it counted, Rent dropped off your bills, out of safe to spend and the reminders, because $550 didn't look like the $1,650 of other months. A bill now counts what leaves the bank, so January's $1,650 is still planned for.
- **A charge sent to Split it follows the expense there.** You sent a $90 Costco run to the House group with only your share counted, then deleted it in Split it (or took Jo off it). Budget it kept counting $30 as yours and $60 as owed back by housemates. Now, once Split it is checked again (every 10 minutes), a deleted expense makes the whole charge yours again and a changed split changes what is owed back, the same as for a charge divided from To split.
- **"What needs me" warns about rent due on the 1st.** On Dec 29 to 31 your assistant's list left out the rent due Jan 1 because December's was paid, though the reminder still came the evening before. A bill due in the next 3 days is listed even when the last one was paid.
- **Your assistant stops nagging about going over budget.** "What needs me" listed "Shopping is over budget by $33.26" though overspending just carries over and there is nothing to do. It is gone from that list, as it is from Needs you in the app and on Home it. Ask about your budgets and you still get the full picture.
- **A return isn't one of your top places.** A $59.99 top bought at Winners and taken back left Shopping at $0, but "where most money went" (spending_summary, the report for any dates and By store in Reports) still listed "Winners $59.99". Money back at a place now comes off that place, and a place you only got money back from isn't listed.
- **The report for any dates counts money back on something bought earlier.** A top bought in November and returned in December dropped out of December's report, so it read $59.99 more out (and less kept) than the month's money out on spending_summary and month_report. The return now comes off the total, and your assistant is told which category it was ("Money back on Shopping bought before 2026-12-01").
- **A return counts in the spending check-in.** "Everyday spending so far" counted the top and not the return, so it read $59.99 more than your budgets did. Money back now comes off, as it does in the budgets.
- **Searching for an amount finds that amount.** Asked for the $90 charge, your assistant got every $1,636.90 paycheque, and "12" found anything with 12 in it. "90" now finds $90.00 to $90.99 and "64.20" finds $64.20 ("$1,636.90" with its comma works too). A charge where only your share counts is also found by its whole amount, so the $90 Costco run you shared turns up.
- **Your year by main category.** The year review listed Transport and Gas apart, so "Transport" read $307 less than the report for the same year. It now gives main categories with the smaller ones inside ("Transport $3,098.92 (Gas $307.00)"), the same as the other reports. One subscription now reads "1 subscription costs".
- **Taking money out of a goal says what came out.** Taking $500 from a goal with $150 in it took the $150 but said "Took out $500". It now says "Took out $150, all that was in it", and a goal with nothing in it says so.
- **"Amex" is your American Express card.** Since the card took the name "American Express card", asking your assistant to plan paying off "my Amex", make a goal to pay it off or set its statement dates found no card. "Amex" and "my" now work, and the payoff plan also finds a card or loan by its bank, as goals already did.
- **A bill the bank hasn't shown yet is still held back.** Fido due on the 20th that hadn't come through by the 21st dropped out of safe to spend, which went up $55, then down again when the charge came in. The car loan did the same the day after its due day. A bill up to 3 days late now stays held back, as the money calendar already had it. Late for longer, it was most likely paid under another name, and isn't held back twice.
- **The amount a day doesn't jump while a bill is a day late.** A weekly swim class in your Fun budget a day late took every class left that month off what was set aside, so "about $5.75 a day" read $11.22 for three days. Spotify a day late did the same with its $12. A bill a few days late, and the payments after it this month, stay set aside.
- **Your share of a house bill stays spoken for until you pay it.** On Jan 1, once Split it posted the rent Jo pays, its next due day moved to February, so your $1,100 share dropped out of safe to spend and the money calendar until you sent it. It now stays held back for a week after Split it posts it, or until a settle-up to Jo comes through. This needs Split it 2.10.1.
- **December's recap comes even if the laptop was off on New Year's Day.** The "how last month went" notification only went on the 1st, so with the laptop off on Jan 1 December's never came. It now goes the first morning the laptop is on in the first week of the month, once.
- **"Chequing is running low" comes once each time it runs low.** One low stretch from Dec 26 to Jan 9 sent it on Dec 26, again on the 28th, on Jan 1 and on Jan 7, because it was tied to the month and the week of the month. It now comes once until chequing is back up, and comes again the next time it runs low.
- **The payoff plan for your car loan uses its real payment.** With no payment saved on the loan, asking how long the car loan takes to pay off got "pay $1,261 a month to clear it in a year", though its $232.66 every 2 weeks was already on your bills. It now uses that bill, about $504 a month, and says so.
- **No money notifications in the middle of the night.** Banks post overnight, so an update at 3 AM sent "$520.00 at Best Buy", "New subscription: Spotify" and "Groceries is at 87%" to your phone then. From midnight to 8 AM what a bank update finds now waits, and goes out after 8 in the morning, once. More than three at once (a night's worth, or the first update after a few days off) come as one notification that lists them, not a row of buzzes; each is still in the app.
- **One reminder for a bill you pay in Split it.** Internet that you pay and split with the house came as "Internet is due tomorrow" from Split it in the morning and again from Budget it at 6 PM. When Split it is linked and its own bill reminders reach your phone, Budget it now leaves that bill out of its evening reminder. Bills Split it doesn't remind you of are reminded as before. This needs Split it 2.10.1.

## v1.11.0 · December 8, 2026

**Accounts that add up at a glance.** Totals on Accounts, pop-ups that end like your other apps, and a sign-in page with the new look.

### New
- **A total for each kind of account.** On Accounts, a heading with more than one account under it (Savings, Credit card) shows what they add up to. On a laptop, a card beside the chart shows what your net worth is made of, one bar per kind.

### Improved
- **Pop-ups end the same way in every app.** Each pop-up has a Close in its top corner, and its main button (Save, Add) is on the right with Cancel on the left, the same as Split it and Drive it.
- **A charge's pop-up has its Close too.** The pop-up for one charge and the "Is this right?" check start with the charge, not a title, so they had no Close in the corner. They do now, the same as every other pop-up.
- **Assistants live in Settings.** The block about connecting Claude, Muse or ChatGPT left the Accounts page. It is in Settings, under Your other apps and assistants, with the list of what an assistant can do.
- **Every page starts the same way on a laptop.** On Home, Budgets, Plans and Activity the heading runs across the page, with the month at the right edge, and the two columns start level.
- **Enter saves on a laptop.** In a pop-up, pressing Enter in a box presses its main button (Save, Add, Create), so you can type an amount and press Enter. In "Can I afford it?" Enter presses Check. On a phone the return key still only puts the keyboard away.
- **Buttons answer the mouse.** On a laptop, a button changes shade when the pointer is over it, so you can tell what a click will hit. Touch screens are unchanged.
- **More on the first screen of a laptop.** On Home, Recent moved into the right column, under Save more, so your latest charges show without scrolling. Trends puts the categories beside the chart, so the whole page fits on one screen. Phones are unchanged.
- **Even gaps on Home and Trends.** The card under the quick-add box and the year button under the Trends card sat a touch closer than everything else on the page. They use the same gap now.

### Fixed
- **The join page has the app's icon in its browser tab.** It showed a blank page icon.
- **The sign-in and join pages have the new look.** Since v1.3.0 they showed the old purple page with a very large picture on any screen taller than a small phone. They now match the app and the sign-in pages of Split it and Drive it.
- **Hidden amounts are all hidden.** With the eye turned off, the big figures were blurred but amounts inside sentences, on pills and on chart scales still showed ("Next: Car loan $232.66 tomorrow", "Over by $585", "Up $4,200 since July"). Each of those now reads "$•••" until you tap the eye again.
- **A long goal name fits on Home.** On the main card a goal's name takes up to two lines instead of being cut after a few words.
- **Chart scales stay short.** A scale reads "$1.5k", "$20k" or "$1.2M", never a long row of digits.
- **A long budget name wraps.** On a small phone a long name was cut off beside its amount.
- **Pay that is due today reads right.** When your pay is due today and has not landed yet, Home and Safe to spend say so, instead of "for the 0 days until your next pay".
- **"Can I afford it?" answers for a day far ahead.** Picking a day more than six weeks away used to show nothing. It now says the day is too far ahead to tell, and the day picker stops at about five and a half months.
- **The subscriptions tile on Year** says how many there are, what they cost and "a year" on three clean lines. The word Subscriptions used to break in two.
- **A short window keeps every tab.** With the phone on its side, or a laptop window that is short or zoomed in, the side bar ran off the bottom and Activity, Accounts and Settings could not be reached. The bar now tightens to fit, and scrolls if it still cannot.
- **An account's details line starts level.** In the pop-up for one account, the small line with the bank, the last four digits and when it last updated started a little further in than the name above it. It now lines up.

## v1.10.1 · December 8, 2026

**Bills and paydays that move by a day or two land where they belong.** Rent sent on the 30th for the 1st, a bill your bank took on the 1st instead of the 28th, or pay that comes on the Friday before a weekend no longer confuses Plans, safe to spend or the money calendar.

### Fixed
- **A bill paid just before or after the month turns counts for the month it was due.** Rent due on the 1st and sent on the 30th showed as late for the whole next month, and safe to spend held its money back a second time. A bill due on the 28th and taken on the 1st ticked off the next month’s bill instead of the late one. A payment within 6 days of a due day now counts for that due day.
- **A bill you added that your bank charges also show is counted once.** When you added Rent or Netflix by hand and Budget it also spotted it in your charges, it was listed twice, held back twice in safe to spend and drawn twice on the money calendar, and the one you added never showed as paid. The two are now one bill: yours, with its payments and price changes.
- **A bill no longer drops off the list on the 1st.** A spotted bill whose last payment went out a day or two early looked "stopped" on the first days of the next month, so it left Plans and its money came back into safe to spend for a few days.
- **A bill due at the end of the month is still late on the 1st.** A bill due on the 30th and not paid was forgotten at midnight and showed as due next month. It now stays late for 6 days, the same as any other late bill. A bill you add today is never late for a day before you added it.
- **Payday that moves for a weekend.** Pay for the 1st that came on Friday the 30th was expected again two days later, so safe to spend left out a whole month of bills for those days. Pay on the 15th that once came on the 14th was skipped on the 14th of later months ("next pay: the 30th"). Budget it now works out the day each payday is meant for, moves it to the Friday when it has seen that happen, and knows a payday that came early has come. The money calendar draws such a payday once.
- **The morning of payday.** Until the bank showed the deposit, the next payday jumped a whole pay period ahead, so safe to spend held back two more weeks of bills and dropped, then bounced back when the deposit arrived. Pay that is due today, or was due in the last 2 days and hasn't shown yet, is now expected today.
- **A bill isn't late for a day before you added it.** Add "Storage, due the 1st" on the 3rd and it was late at once, the money calendar paid it that day, and Plans showed "Late?" for it in every month back to last year. It is now due from its next day on, the month you added it shows it without the late mark, and the months before don't list it.
- **"Can I afford it" for a day more than six weeks away.** The answer was blank on the page and an error for an assistant, because the calendar stopped at six weeks. It now looks as far as the day you pick and two weeks past it, up to about six months, and an assistant is told when a day is too far. The lowest point "without it" is now counted from the same day on, so the two numbers differ by exactly the purchase.
- **What is free to move at month end keeps next month's rent.** The month-end picture your assistant uses to set a savings move stopped on the last day of the month. On the 28th, with $2,000 in chequing, rent due on the 1st and pay on the 8th, it said $1,800 was free to move. It now looks on to the day before the next pay, so that reads $150, and it says which day chequing dips.
- **The money calendar past three months.** A 90-day calendar could leave out its last bills and card payments. Every month it reaches is now there.
- **Safe to spend and the money calendar agree about bills on a card.** For a card with its statement dates, the calendar left a card-paid bill to the card payment, but safe to spend held the bill back and the card payment too. Safe to spend now does the same as the calendar.
- **A subscription that went up shows its new price.** When Netflix went from $16.49 to $18.99, the bill read "about $18.49" for months, because old and new prices were averaged. A price that moved once and stayed is now the new price, in the bills list, safe to spend and the money calendar. A bill that really changes every month (hydro) still shows its average.
- **$1,250.00, not $1250.00.** Amounts of a thousand dollars or more lost their comma in notices and answers: a big charge under Needs you, the card payment and budget reminders, and lines like "Added $1,500.00 to Trip". They are now written the way the screens write them.
- **A day is said as a day.** The card payment reminder read "due 2026-12-15" and a planned purchase "on 2026-12-20". They now say "due Tuesday, December 15".
- **An assistant's retry doesn't add a bill twice.** When an assistant sent the same bill or planned purchase again within two minutes (it does that when an answer is slow), both were saved, held back twice in safe to spend and drawn twice on the money calendar. The second one is now answered with "Already added a moment ago", as cash purchases and goals already were.
- **A pending charge keeps what you did to it when it posts.** Some banks post a charge under a new number without saying which pending charge it was. Budget it then threw the pending one away, with the category, note or split you gave it, and the posted one came in as new to check again. When the account, the amount and the name match and it posts within a week, it is now the same charge carried on.
- **Your year in January.** In the first days of a new year, an assistant asking for the year review got "No spending yet" and stopped there. The answer now adds that last year is there to ask for.
- **A goal whose month has gone by.** An assistant still read it as "$60.00 a month to finish by" a month that was over. It now says what is left and that the month has passed.
- **Your share counts right after a split.** When an assistant moved a charge to Split it, divided it there and then asked for your budget, it still got the whole charge for up to ten minutes, because only an open page looked at Split it. The assistant’s answers now look first, so a $60 dinner split three ways reads as your $20 at once.
- **"False" means no.** A yes or no sent by an assistant as the word "false" counted as yes, so "always: false" still made a rule. The words are now read as meant, anything else is refused, and a list of ids has to be text.
- **A return day that can't be right.** A last day to return something that fell before the day you bought it, or a warranty ending before the purchase, was saved, and the answer still promised a reminder two days before. Those are now refused, a year like 2062 is caught, and a day that has already passed says so.
- **A ten-million-dollar coffee.** An assistant that slipped a few zeros into a cash purchase had it saved. A cash purchase of a million dollars or more, or any amount of a billion or more, is now refused with "Check the amount".
- **Money back that didn't come after all.** When your bank showed a refund as pending and then took it away, the purchase stayed ticked off as "money back received", and the real refund that posted days later was never matched to it. The purchase now waits again, and the real refund ticks it off.
- **A charge that is gone leaves Split it too.** A pending charge your bank took back, or a cash purchase you deleted, stayed in Split it's To split list if you had moved it there. Dividing it there then changed nothing in your budget. It now comes off that list (this needs Split it v2.9.1 too).

## v1.10.0 · December 6, 2026

**Settings that match your other apps.** Small things that make Budget it look and read the same as Split it, Drive it and Home it.

### New
- **Choose how often each bank updates.** Under Accounts, each bank has an Updates picker: 3 times a day, twice a day, once a day or every 2 days. It also says when the next update is due, and a line under the banks shows how many times Budget it asked Plaid today and this month. Update at the top still asks right away. (Needs the laptop side from v1.9.4; without it the picker stays hidden.)

### Improved
- **Look is one switch.** In Settings, Auto, Day and Night are one switch with three parts, the same as in your other apps, instead of three loose buttons.
- **Plans starts with the number.** The month picker sits beside the title, the same place as on Budgets and Activity, so what is still to pay is the first thing on the page. Add a bill moved to the end of the bills list.
- **Save purchase stays in reach.** On the Add a purchase sheet, the Save button stays at the bottom of the sheet while the categories and the date scroll behind it, so adding a cash purchase never needs a scroll. What the purchase does to its budget ("$614 left for groceries after this") sits right above the button. The same goes for every long sheet: open a charge or Add a bill and Save and Cancel are there without scrolling two screens down.

### Fixed
- The small headings in Settings ("Look", "Reminders", "Saving") and the bills summary on Plans were drawn in the wrong lettering and size. They now match the rest of the app.
- On a laptop, a setting that sits alone in its group (Monthly recap, Before you shop) fills the card instead of leaving an empty half beside it.
- On Plans, the Still to pay card and the calendar under it touched. They now have the same space between them as every other pair of cards.
- On a laptop, a goal on Plans no longer squeezes its words into four short lines: Add to goal sits under them, as on a phone.

## v1.9.4 · December 6, 2026

**Far fewer requests to Plaid, and a late bill still comes again.** Each bank now updates at its own pace, Budget it stops asking banks that have nothing new, and four places where a number could be off are fixed.

### New
- **Each bank updates at its own pace.** Pick every 2 days, once a day, twice a day or 3 times a day for each bank (Accounts, Banks). A bank starts at once a day, and American Express at 3 times a day. **Update** on the Accounts page still asks every bank right away.
- **A count of the requests.** Budget it counts every request it makes to Plaid and shows today’s and this month’s number. Your assistant can see it and change a bank’s pace too (bank_updates, set_bank_updates).

### Improved
- **Most of the requests are gone, roughly 8 in 10.** Before, every bank was asked 4 times a day and again each time Plaid had news, with 3 or 4 requests each time. Now a bank is asked when its turn comes, a bank with nothing new isn’t asked at all while Plaid’s messages arrive, the list of bills Plaid finds is fetched once a week instead of every time, and holdings once a day.
- **No paid extras start by themselves.** Plaid charges a monthly fee per connected bank, however many requests are made, and two of its products cost extra per bank: the bills it finds and what investment accounts hold. A newly connected bank now gets transactions only. Banks that already use an extra keep it. `PLAID_EXTRAS=on` in `budget-it.env` brings the old behaviour back; Budget it finds bills from your charges by itself either way, and holdings can be typed in.
- **You can see which banks carry a paid extra.** Plaid keeps charging for an extra for as long as that bank stays connected, asked or not, so the only way to drop one is to disconnect the bank and connect it again. Your assistant’s bank_updates now says which banks have one and how to drop it, and the app’s data carries it for each bank.
- `SYNC_HOURS` is no longer used. `BANK_HOURS` sets the starting pace for banks that have none of their own.

### Fixed
- **A bill that is late stays on the money calendar.** While a bill was a few days late, its next payments dropped off the money calendar, and a weekly or every-2-weeks bill was no longer held back in **Safe to spend**. Now the late one counts today and the next ones stay on their days.
- **A card’s payment lands in the right month.** A card whose statement day and due day are only a few days apart (statement on the 20th, due on the 25th) showed its payment five days after the statement. It is now due on the 25th of the month after, the way the bank does it. Cards with the usual three weeks between the two days are unchanged.
- **A returned purchase comes off what you spent.** Buy something for $900, send it back, and “Spent so far” for the month still said $900 while Shopping said $0. The month, the year in review (with its “kept” amount and top places) and a tag’s total now take money that came back off, so they add up to what the categories show.
- **Pay that is taken back is not spending.** In the year in review it counted twice, once as less earned and once as spent, and “Income” showed up as something you spent on.
- **Assistants can’t make a category called “[object Object]”.** A list, an object or “true” where a name belongs is now refused with what is wrong (“name has to be text”), and nothing is saved.
- **A charge divided in Split it keeps following it.** When you divide a charge in Split it and later delete that expense or change its split there, Budget it now picks that up: your share is worked out again, or the whole charge counts again and waits in Split it to be divided. It used to stay the way it was first divided.
- **Your assistant sees the whole category.** Asking your assistant for the charges in a main category such as Transport now includes the smaller ones inside it (Gas, Parking, Car care), the same as the budget and the total do. This also lets Drive it find car costs.

## v1.9.3 · December 5, 2026

**Plain names, nothing cut off.** Stores, bills and accounts read the way you’d say them instead of the way your bank prints them, and nothing on a screen is cut short.

### Improved
- **Plain names everywhere.** “NETFLIX.COM 866-579-7172 ON” reads **Netflix**, “REAL CDN SUPERSTORE #1520 BRAMPTON ON” reads **Real Canadian Superstore**, and an e-Transfer reads as the person’s name. Activity, Home, Plans, the money calendar, reports and the Year page all use the plain name. Open a charge to see the line from your statement, and search still finds either one. A name you typed yourself is left alone.
- **Account names in full.** “TD UNLIMITED CHEQUING ACCOUNT” reads **TD Unlimited Chequing**. Under a charge the account is short, like **Card ···7710**, so the line fits. An account you renamed keeps your name.
- A bill that changes month to month says **about** before the amount instead of a “~”, which read like a minus.
- Charges moved to Split it carry the plain name.

### Fixed
- Long names wrap onto a second line instead of being cut off, and the New dot stays in view beside them.
- The small dots between details no longer hang at the end of a line or start the next one.
- Labels on the Year and Trends tiles show in full on a phone and a laptop, and cents stay readable.
- A goal’s **Add to goal** button no longer squeezes the goal’s details on a phone.
- “What’s left until then?” on Home is easier to tap.
- “What it can do” under Your AI assistant lists plain sentences instead of code names.
- Budget rows show whole dollars left, the same as the other rows.

## v1.9.2 · December 5, 2026

**A shorter Home.** Home no longer repeats your budgets and bills, which have their own pages.

### Improved
- **Your goal on the top card.** The card on Home now shows your goal next to what you spent: how far along it is and what’s left (a goal to pay off a debt comes first). Tap it to open the goal.
- **Wasted.** Dining out and shopping are one number on the card, Wasted, with your usual week under it.
- **Bills on Home are one line.** The next payment and when it’s due, how many payments and how much in the next 3 weeks, and chequing’s lowest point. Tap it for Plans, where every bill of the month is.
- **The budgets list left Home.** It’s all on Budgets. A budget that’s over still shows under Needs you.

## v1.9.0 · December 5, 2026

**Pay off debt as a goal.** Make paying off a loan or a card a goal that fills in by itself, and give a card just its statement day to see what to pay and when.

### New
- **Pay off a debt as a goal.** Plans, New goal, **Pay off a debt**: pick a loan or card and the month you want to be debt-free. The goal starts at what you owe and fills in as the balance goes down, so there’s nothing to add by hand, and it shows what to pay each month to get there, interest included when the rate is known. A savings move your assistant sets for the goal comes off the loan. Assistants: `create_goal` with `pay_off`.
- **Card payments in Plans and Coming up.** Each card with a statement day shows what’s left on its last statement and when it’s due, and the next statement as it builds, worked out from the card’s balance and purchases.

### Improved
- **The Home card watches dining out and shopping.** It compares the last 7 days of dining out and shopping with your usual week. Groceries, bills and other needs no longer count against you. Two tiles show dining out and shopping, each with its usual week. It also counts the days you cooked at home (days with no eating out). This replaces the no-spend days tile.
- **A card needs only its statement day.** Type the day your statement comes and the payment is taken as due 21 days later (the least a Canadian card gives). Type the due day too if your statement says another day. The money calendar, safe to spend and reminders use it. Assistants: `set_card_dates` with only `close_day`.
- Goal names wrap instead of being cut off, and the Plans section is called Goals.

## v1.8.0 · December 5, 2026

**Spend less, and every bill payment counted.** Home now shows how your last 7 days compare with your usual week, so the big number grows when you spend less. Bills that come every 2 weeks show and count each payment.

### New
- **Spend less card on Home.** The big card shows how far under (or over) your usual week of everyday spending you are, for the last 7 days, with a bar against your usual week. Two tiles show what you spent today and how many no-spend days you had this week. The card glows amber when you’re under or level and turns soft red only when you’re over your usual week. Safe to spend is still one tap away under the card (“What’s left until then?”), and Before you shop keeps using it. When bills before payday are more than what’s in chequing, it shows under Needs you.

### Improved
- **Bills every 2 weeks, counted twice.** Plans counts payments, not bills: a loan every 2 weeks shows both December payments, each marked “Every 2 weeks · 1 of 2” and “2 of 2”. The month’s card says what’s still to pay and how many payments are left, and it always matches the list under it.
- **Coming up on Home** lists every payment due in the next 3 weeks, so both loan payments show, with the total in the header.
- **Bill names read clearly.** Long names wrap onto a second line instead of being cut off, names in capitals read in normal case (“Loan Payment”), and the bank’s raw account name is gone from bill rows. The bill’s own page shows the account as “Chequing ···005”.
- Each bill row says when it’s due in words: “Monday · in 2 days”, “Paid Tuesday” or “Late? Was due Monday”.

## v1.7.0 · December 5, 2026

**Saving on autopilot.** Your assistant works out what you can put away this month, Budget it reminds you to move it, and your iPhone shows what’s safe to spend the moment you open a shopping app.

### New
- **Move what your assistant sets.** Muse (or any connected assistant) reads how your month ends with the new `month_end_outlook` tool: chequing now, pay still coming, bills and card payments, your usual everyday spending, the lowest point, and what’s free to move while keeping $200, plus every loan and open goal. It then sets the move with `set_savings_move`, split across goals, loans or plain savings by name. Home shows “Muse: move $300” at the top of Needs you and your phone gets a notification. Move the money in your bank’s app and tap **I moved it**: each part goes into its goal, and comes off a loan you keep by hand. **Not this time** puts it away. A move nobody answers goes away after two weeks. Budget it never picks a percentage for you.
- **Debt first.** A loan (from your bank, or one you add under Accounts) with its interest rate and monthly payment shows when you’ll be debt-free, highest interest first, and your assistant sees it when it plans the move. A loan without them shows “Plan paying off Car loan” under Needs you.
- **Before you shop.** An iPhone automation (Shortcuts, Automation, App) shows one line the moment you open Amazon, Shein, Temu, Uber Eats or any app you pick: “Safe to spend $1,725 until Tue, Dec 15, about $157 a day. Shopping is over by $513 this month.” When you’re over, it starts with “Stop” and reminds you which goal skipping it keeps on track. Settings, Before you shop has the steps and the key.

### Improved
- **Bills due before the month ends.** Add a bill (like rent) as “1 day before month end”, or any number up to 9, or the last day of the month. Rent 1 day before month end is due on the 30th in December, the 29th in November and the 27th in February. Plans, the money calendar, safe to spend and reminders all use the right day, and the form shows the next date (“Next: Wednesday, December 30”). Assistants can add one with `days_before_month_end`.

### Security
- The Before you shop key is its own key. It reads that one line and nothing else, and the Apple Pay shortcut’s key can’t read it.

## v1.6.0 · December 5, 2026

**A new look, and only your share counts.** One glowing card for the number you open Budget it for, every bill of the month you pick, Settings in one place, and a Save more card on Home. With Split it linked, Budget it knows which bank lines are shared with housemates, and your share of the house bills a housemate pays is in your plan.

### New
- **Only your share counts.** Budget it checks Split it for the last 45 days. A charge you paid that is also a Split it expense (groceries for the house, the internet bill) is offered as your share only: the rest becomes money owed back by housemates. Money in that is a housemate paying you back in Split it is offered as paid back, not income, and confirmed in Split it if it was still waiting there. Money you send a housemate to settle up counts as what it paid for (your share of their rent, internet or groceries) instead of a transfer that counts as nothing. Matching is by amount and date only, and nothing changes until you say yes; say no and it isn’t offered again. Assistants: `split_it_matches`, `accept_split_match`, `dismiss_split_match`.
- **Your share of house bills in your plan.** Bills in Split it that a housemate pays (rent, hydro, internet) come into **Safe to spend** and the **money calendar** as “(your share)”, so the money you’ll owe is set aside before payday. A bill that changes every month uses your share of the last one. A bill you already track in Budget it isn’t counted twice, and a bill you pay yourself comes in from your bank as usual.

### Improved
- **Safe to spend glows.** On Home, Safe to spend (or Left to spend, before you set a payday) is a glowing amber card, with its two numbers in soft tiles underneath. When you’re over, the card turns soft red instead, so you can tell at a glance.
- **Trends and Reports sit side by side** on Activity as two tiles, instead of two full-width buttons. “Reports: any dates, by store, needs and wants” used to run off a 390px phone.
- **A shorter category filter on Activity.** It shows main categories only. Pick one and its smaller ones (yours too) open right beside it, like Coffee, Takeout and Bars beside Dining out. What each one finds hasn’t changed.
- **Long button names wrap** onto a second line instead of running off the screen.
- **Every detail shows.** A row’s second line (the bank and account, “Usually $367 a month · Nov +30%”) wraps instead of ending in “…”.
- **Charts are easier to read.** Their words were about 8px on a phone and are now 10px, and “Usual” stays readable on top of the bars.
- **Money calendar:** when today is already the lowest point, Home says “Never below $2,384 in the next six weeks” instead of naming today’s date.
- **Every bill of the month you pick.** Plans has a month picker (arrows by the month’s name). It lists every bill due that month, paid ones too, marked Paid, with a total line: “9 bills, $1,412.36 · 4 paid, $612.40 still to come”. Bills every 2 weeks or every week show each time they’re due.
- **Settings in one place.** Settings is in named groups, in the same order as in Split it, Home it and Drive it: Look, Reminders, You, Budget it, Your other apps and assistants, Your data, About. Look is Auto, Day or Night. “Remind me before a bill” moved from Plans into Reminders, and Plans keeps one line with Change in Settings.
- **Save more on Home.** A card near the top shows what you’ve kept so far this month (and last month), what your subscriptions cost a year, and what your goals need a month. Each row opens the page to act on it.
- **The same tab bar in every app**, and notices are plain cards with no glowing edge on one side.
- `what_needs_me` says how many bank lines are already in Split it, and `safe_to_spend` marks house bill shares.
- `safe_to_spend` also sends your next and last payday and the usual pay, so Home it can answer “When do I get paid?”
- **Drive it in Your apps.** When Drive it is set up next to Budget it (DRIVE_IT_URL), Your apps can open it too, like Home it already does.
- **Shared files stay the same.** The files Budget it shares with Split it and Home it are listed in shared-files.json, and a test fails when one changes here without the others. `node tools/shared-files.js check` compares them with the apps next to it.
- Assistants are told how Budget it, Split it and Home it fit together.
- Payments you send to settle up in Split it aren’t counted again as everyday spending in the money calendar.

### Fixed
- At night, the Home & bills bars on Trends and the up and down arrows under “stood out” could hardly be seen.

Needs Split it 2.7 or later. Everything works as before without it.

## v1.5.2 · December 5, 2026

**Safer and steadier.** Fixes from the December 5 review: the away lock, sign-in guessing, bank updates, bills across a month end and backups.

### Security
- **The away lock can't be turned off without the PIN when the PIN is Home it's.** A phone locked away from home now needs Home it's PIN (or your password) to turn the lock off, set a new PIN or disconnect Home it.
- **Wrong PINs wait longer each time:** 15 minutes, then an hour, then 6 hours, then a day, and you get a notification each time. When Budget it answers "locked", the phone forgets the copy of your budget it kept.
- **Sign-in guessing is slower and can't be reset.** Signing in to your own account no longer clears misses aimed at someone else's, many tries at one account at once wait their turn, five wrong codes end that sign-in, and ten in an hour pause codes for the account. Your account is never locked by someone typing your name.
- **Changing your password signs your assistants out**, and turning on a sign-in code asks for your password.
- **A restore keeps today's assistant keys** instead of bringing back ones removed since the backup. It says how many were kept and which banks it no longer shows (they are still connected at Plaid: disconnect them there or connect them again).
- **A shared account shows only what the app shows:** name, bank, type, last digits, balance and its charges' date, name, amount and category. Notes, Split it marks and Plaid ids stay yours.
- Budget it won't start if the key that opens your bank connections is missing or wrong, instead of making a new one and breaking every bank.
- A sign-in handed over by Home it can't remove the Apple Pay shortcut's key, and downloads (receipts, CSV, your data, backups, live updates) carry nosniff.

### Fixed
- **Undo during a bank update no longer loses the new charges.** Undo puts your budget back in place and keeps bank charges and accounts that came in since.
- **Bills across a month end.** A bill due on the 1st gets its reminder on the evening of the 31st, and a late bill still counts in Safe to spend until it is paid.
- **A bill paid under another name.** Mark a bill paid for the month, or give it the name the bank uses for it ("Name on the bank charge").
- **An assistant's change shows up right away** on open pages and is saved before it answers.
- **Removing a person disconnects their banks at Plaid first.** If Plaid can't be reached, nothing is deleted and you're told which bank.
- **A charge sent to Split it is added once,** even when the answer was lost and it's sent again later (needs Split it 2.6.2).

### Improved
- Limits on what one person keeps: 200 rules, 100 bills, 50 goals, 50 accounts added by hand, 2,000 receipt photos and 10 open live updates.
- A new bank is refused once your Plaid plan's bank limit is used up (reconnecting still works).
- The time zone is shown when Budget it starts, and the health page warns when it is UTC (reminders would come at the wrong hour).
- Only the last 5 "before restore" copies are kept.

## v1.5.1 · December 5, 2026

**Feels like an app on your phone.** Screens stay put when you drag them.

### Fixed
- **Sheets no longer slide sideways on iPhone.** The date box in Money calendar’s “Can I afford it?” (and other date boxes) drew wider than the screen, so the whole sheet could be dragged left and right. Date boxes now fit, and no page or sheet moves sideways or bounces past its ends.
- **A missing space in Money calendar.** “…two weeks from now.Add the statement dates” now reads “…two weeks from now. Add the statement dates”.

## v1.5.0 · December 4, 2026

**See what’s coming, and never count a purchase twice.** A money calendar for the weeks ahead, your card’s statement dates, money you’re owed back, Apple Pay purchases the moment you tap them, and a PIN when you open Budget it away from home.

### New
- **Money calendar.** Your chequing day by day for the next six weeks: pay coming in, bills and card payments going out, and your usual everyday spending from chequing. It shows the lowest point and warns when a day dips under $100. **Can I afford it?** checks a purchase on a given day, and **Put it on the calendar** keeps it there as a planned purchase. Home shows the lowest point under Coming up. Assistants: `money_calendar`, `can_i_afford`, `plan_purchase`, `remove_planned`.
- **Card statement dates.** On a credit card, type the day its statement closes and the day the payment is due (only the due day works too: the statement is taken to close 21 days before). Budget it works out what the last statement asked for and what’s left of it. **Safe to spend** now only takes off a card payment that’s due before payday, instead of the whole balance, and you get a reminder before the due date. Assistants: `card_statements`, `set_card_dates`.
- **Money coming back.** On a purchase, mark that money is coming back (a return, a refund, a work expense). It’s ticked off when the credit arrives: the same store, or exactly that amount, and the credit takes the purchase’s category so the two cancel out. Nothing after two weeks and it shows under Needs you. Assistant: `expect_money_back`.
- **Return-by and warranty dates** on a purchase. You’re reminded two days before the last day to return it, and on the day. The warranty date stays with the receipt photo. Assistants: `set_return_dates`, `returns_and_refunds`.
- **Catch Apple Pay purchases.** An iPhone Shortcut (Settings, Catch Apple Pay purchases has the steps) sends each purchase to Budget it the moment you tap, with its own key that can do nothing else. The purchase shows as “Waiting for the bank”. When the bank’s copy arrives (the same amount and card, within a few days, and a name that fits), it goes into the purchase you tapped instead of beside it, keeping your category and note. A tap the shortcut sent twice counts once, a tap that arrives after the bank’s copy is matched to it, and a pending charge that posts under a new id stays one purchase. If the bank never sends one within a week, Needs you asks whether to keep it or remove it, and you can put a tap together with a bank charge by hand.
- **Home and away.** Set a PIN under Settings, Home and away. Opened from outside your home network, Budget it asks for it (once every 12 hours on that phone); at home it opens as usual. Connected to Home it, it follows who is home: it asks for the PIN when your phone isn’t home, uses Home it’s PIN for all your apps, and blurs amounts (and keeps them out of notifications) when someone else is home without you. Five wrong PINs and it waits 15 minutes.
- **Reports.** Pick any dates (this month, last month, 90 days, this year, or your own). Money in, money out and what you kept; a picture of where it went; spending by category with the smaller ones inside; spending by store; and **needs, wants and savings** against the usual 50, 30 and 20. Assistant: `spending_report`.
- **A recap on the 1st.** A short look at last month on Home and as a notification: what came in and went out, what you kept, the biggest category and store, and what moved most from the month before. Turn it off in Settings.
- **Assistant routines.** Ready-made wording to give Muse, Claude or another assistant: Sunday money check-in, Month close, Morning brief to the Inbox and Check my new charges, each with a Copy button (Settings, Assistant routines). Connected assistants also find them by name. The same routines are in Split it and Home it.
- **Bills every 2 weeks or every week.** Add a bill that comes every 2 weeks (biweekly) or every week, with the day the next one is due. Budget it also spots them from your charges: three or more about 14 days apart (four about 7 days apart) at the same price, or a subscription or home bill. Your bank’s weekly and every-2-weeks bills come in too. Each one shows on Plans and its calendar, counts every time it comes in safe to spend, the per-day amount and the money calendar, and gets your usual reminder. Subscriptions add up over a year the right way (26 or 52 times). Assistants: `add_bill` takes `every: "2weeks"` or `"week"` with `start`, and `list_bills` says how often each one comes.

### Improved
- **Exchange rates update every morning** from the Bank of Canada (or another source when your home currency isn’t the Canadian dollar). Turn it off under Currencies to keep your own rates.
- **Updates for the same bank take turns.** The daily update, a bank’s own message and the Update button can no longer run at once for one bank, so the same charge can’t come in twice and updates stay in order.
- Card payment reminders, return-by reminders and late refunds come with your usual bill reminders.
- `what_needs_me` also lists late refunds, returns due, taps the bank never sent and card payments due.
- **The newest assistant connector version (2026-07-28).** Assistants that use it can ask what Budget it offers (`server/discover`), list tools and routines with how long to keep them, and are refused clearly when a header doesn’t match. Assistants can sign in by giving a web address for themselves instead of registering first. Older assistants work as before.

### Fixed
- **Budget it never sits on “Opening your budget” for good.** If the laptop answers but never finishes, the phone stops waiting after 20 seconds and opens your last saved copy instead. If something goes wrong while opening, Budget it says what went wrong, with Try again and “Clear this phone’s copy and try again” (your budget on the laptop is not touched).

### Security
- The Apple Pay shortcut’s key can only add a purchase: it can’t read your budget or change anything else, it’s stored hashed, and it’s limited to 40 purchases an hour. Remove it any time.
- A PIN is stored hashed, and changing or turning it off needs the PIN you have now or your password.

## v1.4.0 · December 3, 2026

**Let your assistant check your charges, more categories, and split charges later.** Instead of going through new bank charges yourself, ask your AI assistant (Muse, Claude) to do it. And move a charge to Split it now, to divide between friends there later.

### New
- **Move to Split it, divide later.** On a charge, tap Move to Split it: it waits in Split it under To split until you divide it between friends or a group. Then only your share counts in your budget, and if you remove it there it's all yours again. Your assistant can do it too (`move_to_split_it`). Needs the matching Split it update.
- `review_charges` checks many new charges in one go, each with its own decision: keep or change the category, make a rule for that place, add a note or #tags, or hide it from totals.
- `split_charge` moves part of a charge into a second category.
- **More categories, and smaller ones inside them.** New main categories: Personal care, Travel, Pets, Gifts & giving, Education, and Fees & interest. Inside the main ones: Coffee, Takeout & delivery and Bars (Dining out); Gas, Transit, Taxi & rideshare, Parking and Car care (Transport); Rent or mortgage, Utilities, Phone & internet, Insurance and Household (Home & bills); Clothes, Electronics and Online orders (Shopping); Streaming & apps, Movies & events and Hobbies (Fun); Pharmacy, Doctor & dental and Fitness (Health). Spending in a smaller one also counts in the main one, so a budget can be on Dining out as a whole or just on Coffee. Pick a main category and its smaller ones appear under it. You can add your own inside a main one too.
- Bank charges land in the smaller categories where the bank says what they are (coffee shops, gas, rent, phone, streaming...), and your old charges stay where they are.
- Your assistant can add categories (`add_category`), and its spending summary shows the smaller ones under each main one.

### Improved
- `new_charges` says why each category was picked (your rule, same as last time there, or only a guess) and what that place usually costs, flags possible double charges, unusually big charges and new subscriptions, and also answers as data.
- After a restart, banks that missed their turn are updated within a minute. Before, every restart (an update, the laptop waking up) pushed the next scheduled bank update a full six hours out.

### Fixed
- **A new bank's older history no longer piles up in "New from your bank".** Plaid sends the last month first and up to two years of history on a later update, and all of that history was marked new: hundreds of old charges waiting to be checked one by one. Now only charges from the two weeks before the bank was connected, or newer, wait there. History that already piled up leaves the list when the app starts; the charges themselves stay, with their categories.
- A bank update no longer fails, or shows the bank as broken, because the bills lookup or a phone notification didn't go through. Transfers in that update are matched as usual.
- Bank webhooks: one bad answer from Plaid while its signing key was looked up made Budget it refuse every bank message until it was restarted. That answer is no longer remembered, and a message signed with a key Plaid has retired is refused.
- A purchase on a credit card is no longer matched with an equal deposit in another account and counted as a transfer (dinner on the card, and a friend paying you the same amount back).
- Home no longer shows "Invalid Date" and no amount per day when your only pay so far is two deposits on the same day.
- A charge waiting in Split it can't be split into two categories here until it's divided there. Doing both left the whole amount counting in your budget.
- An assistant's Undo can no longer take the Split it mark off a charge that Split it still has.
- Disconnecting a bank while one of its pending charges was matched as a transfer: the other side stops being a transfer.
- `budget_status` says when a bill is late instead of listing it as still to come.
- With the new smaller categories: rent, utilities, phone and insurance are still left out of everyday spending (this week's number, the day-by-day chart, big-charge alerts, top places and budget nudges), like Home & bills itself. A budget on a smaller category is no longer counted twice in Plan your pay or the chart's budget line, and a coffee sent to Split it goes in as food.
- On a phone browser with its address bar showing, the top of a sheet is no longer cut off. Long numbers in the Home and Activity tiles ($115,902.79) shrink to fit instead of running out of the tile, the tab bar keeps all four places on screen on narrow phones, and the "Can't reach Budget it" page has the new look.

## v1.3.1 · December 3, 2026

**A security update.** Nothing looks different. Opening Budget it from your other apps is safer.

### Security
- **"Open it already signed in" is a lighter sign-in now.** When Home it or Split it opens Budget it for you, you never typed your password or sign-in code: the other app used a key kept on the laptop. That sign-in now lasts one day and can do everyday things only. Changing your password, email or sign-in code, making invite links or assistant keys, deleting your account and the owner's page (backups, people) ask you to sign in here with your password first. So a leaked key can no longer take over an account or download a backup.
- **An option to keep that key at home.** With `HANDOFF_FROM=local`, Budget it only hands the one-time sign-in to an app asking from the same computer or home network.
- **Phone notifications only go to real push services.** A notification address must be a public https address. One that points at the laptop or the home network is refused.
- **Stays on https.** Over https, browsers are told to keep using https for Budget it.

### Fixed
- **Connecting a Split it at a public address.** Without `SPLIT_IT_URL` set, Budget it refused every Split it address as "on your home network", because its list of private addresses matched all of them. Public addresses work again; private ones are still refused.

## v1.3.0 · December 3, 2026

**A calmer Budget it, and your bank live.** Budget it takes on the Budget iT design from the Home iT family, new transactions arrive within minutes, and you hear about bills days ahead.

### New
- A new logo from the Home iT family: the same house as Home iT and Split it, part full, with the amber showing what is left. It's on the home-screen icon, the sign-in pages and the side bar.
- **A new look.** Budget it takes on the Budget iT design, part of the Home iT family it shares with Split it and Home it: Day and Night colours that follow your phone, Bricolage Grotesque and DM Sans, Phosphor icons, cards with a hairline instead of thick outlines and solid shadows. Amber marks the one thing to do, blue is money in or on track, rose is something that needs you. Settings, Look picks Day or Night yourself.
- Home opens with **safe to spend until payday** (what's in chequing, less what's spoken for), then Needs you, your three busiest budgets, the bills coming up and your recent spending. Before a payday is known, it shows what's left in this month's budgets.
- Add a purchase says what it leaves in that category's budget ("$112 left for groceries after this", or "will be over by $18") before you save it.
- Bills show their due date like a calendar page, on Home and on Plans; late ones are rose and paid ones blue.
- The assistant connector can do what the app does: `what_needs_me`, `new_charges` and `check_charges` (the Check button), `edit_transaction` (name, note, tags, hide), `delete_cash_purchase`, `add_bill`, `remove_bill`, `bill_reminders`, `set_income`, `update_balance` (accounts kept by hand), `add_rule` and `suggest_budgets`. Read-only keys get only the two that look.
- Your assistant can make budgets with you: `plan_budgets` drafts one for every category from your usual spending (optionally trimmed to save more), shows it next to your pay, bills and goals, and changes nothing until you agree. `set_budgets` then saves the whole plan in one go, and one Undo puts it all back.
- More for your assistant: `edit_goal` and `remove_goal`, `review_subscriptions` (each one's cost a year, biggest first) and `spending_checkin` (how this month compares with a usual one so far, and which budgets are on pace to go over).
- Remind me before a bill: on Plans, under your bills, pick the evening before, 2 days, 3 days or a week. Anything earlier than the evening before still gets a last nudge the evening before, so nothing sneaks up.
- Home it reads your bills from Budget it and shows what's due this week on its home screen ("Rent $1,200 due Friday") and the whole list, with subscriptions, on its Inbox page.
- Plaid webhooks: when a bank has new or changed transactions, Plaid tells Budget it and they come in about a minute later. On by itself when `PUBLIC_URL` is an https address; `PLAID_WEBHOOK_URL=off` turns it off. Banks connected before are switched over when the app starts.
- A bank whose sign-in is about to run out shows Reconnect (and sends one phone notification) before it stops updating, not after.

### Improved
- The assistant connector's `list_bills` also answers with the numbers as data (name, amount, due day, paid, subscription), so apps and assistants don't have to read sentences.
- Reminders that cover more than one bill say which day each one is due.
- One focus ring on fields: the field's border turns blue instead of a second outline around it (as in Split it 2.4.1).
- The fonts come from your own laptop (`public/ds/fonts/`), so the app no longer asks Google Fonts for anything, and the page's security policy no longer allows it.

### Removed
- The Luffy and Hancock guides, their art (`public/art/`), and the wanted poster. A finished goal now says so in a message instead.

### Security
- Every webhook is checked against Plaid's signature: ES256 only, a key fetched from Plaid by its id, the SHA-256 of the exact body, and no more than 5 minutes old. Anything else gets a 401 and is never read. Made-up key ids can't make Budget it ask Plaid for keys more than 20 times in 10 minutes.
- The owner's health check (`/api/admin`) reports the webhook address and when the last signed message came in.

## v1.2.0 · December 3, 2026

**Your apps, linked.** Budget it, Split it and Home it now know about each other and run together on one computer.

### New
- "Your apps" button on the home screen, next to Settings: opens Split it or Home it. It shows up once their addresses are set (SPLIT_IT_URL, HOME_IT_URL in budget-it.env) and stays hidden otherwise.
- Opens already signed in: when Split it is linked with a key for your other apps, Your apps opens Split it as you, without the sign-in page. Home it opens Budget it the same way.
- `node server.js link-split NAME` connects Split it from the laptop, the same as Settings, Split it (`unlink-split NAME` undoes it). Home it's `apps link NAME` runs it for you.
- Home it's bedroom screen can show Budget it inside itself, with a Back button.

### Security
- Only a key made for your other apps (`mcp-key NAME --apps`) can open a signed-in page. Keys for AI assistants, read-only keys and assistant sign-ins can't. The address it gets works once, within a minute.
- Only the apps you list may show Budget it inside them. With none listed, nothing else can, as before.

## v1.1.0 · November 11, 2026

**Safer to run, kinder to your history.** Disconnecting a bank no longer throws away its history, one person's wrong passwords no longer lock everyone out, a full disk no longer stops the app, and you can connect your own AI assistant from Settings.

### Highlights
- **Your history stays.** Disconnect a bank and its accounts, charges and your edits stay put. Reconnect it and the history carries on with no doubles.
- **Built for running behind Coolify and Cloudflare.** Each visitor gets their own wrong-password limit, and changes sent from other websites are refused.
- **Find your people.** Everyone gets an @tag, a friend link with a QR code, and accounts can be shared with the people you pick instead of everyone here.
- **Faster, and works offline.** Opening a budget with years of history takes a fraction of a second, and the phone app keeps working when the laptop is asleep.
- **Connect your own AI assistant.** Link Claude, Muse or ChatGPT from Settings, with one tap if you're already signed in, and make read-only keys.

### New
- New home screen icon: a gold coin with a pink slice. After updating, remove Budget it from your home screen and add it again to see it.
- Settings has a new **AI assistants** page: your connector link with a Copy button, steps for adding it to Claude, and a list of the assistants and keys that act as you, with when each was last used. Make your own key there (it's shown once), tick **Read only** for an assistant that should only look, and disconnect one or all of them with a tap.
- One-tap Allow: if you're already signed in to Budget it in that browser, connecting an assistant takes one tap. This also fixes the dead end for people who signed up with Google and have no password. The page shows where access goes ("Budget it sends access to: claude.ai").
- `node server.js mcp-key NAME --read-only` makes a read-only key on the laptop.
- **People and friends** in Settings: your own @tag (change it any time), find someone already on Budget it by their exact @tag or checked email and send a friend request, your friend link with a QR code ("Make a new link" turns the old one off), and your open invite links and requests with Cancel.
- Share an account with the people you pick: the account sheet has a checkbox for each person, friends first. Accounts that were shared with everyone stay shared with the people who were here, and someone who joins later doesn't see them.
- Disconnecting a bank keeps its history. Its accounts show "Disconnected · history kept", and "Delete this history" removes it for good if you really want it gone.
- Reconnecting a bank carries its old accounts on, matched by bank, kind of account and last 4 digits. Charges that come back again are matched so nothing is doubled, and your categories, notes, tags, splits and receipts stay.
- When a bank needs you to sign in again, your phone gets one notification and it shows under "Needs you" with a Reconnect button.
- If a charge changes after you split it (a tip added when it posts), it's flagged under "Needs you": "<Store> changed from $X to $Y after you split it."
- Settings, **Your data**: download a copy of your own data, or delete your data and your account (you type your name to confirm).
- Extra safety copies of your budgets: one at every start (so every update has one) and one every 6 hours, on top of the daily and weekly ones.
- If the budgets file was damaged at start, whoever runs Budget it sees which copy was used and its date, until they dismiss it.
- Restore also takes a plain `db-….json` copy from `data/backups`.
- The owner's update check marks a security release with a red "Security update".
- Releases are checked on a real Docker host first: build, sign in, restart, and check the data and time zone are still right.
- The README has Docker install steps, how updating works, and a list of every setting.
- When Budget it is updated, a page left open on your phone says "A new version of Budget it is ready" with a Reload button.
- On an iPhone Home Screen Budget it opens like an app with its own name, and the status bar matches light and dark mode.
- The assistant's "safe to spend" answer also comes as data (`safe`, `perDay`, `until`, `currency`, `bills`), so other apps like Home it can show it.

### Improved
- New bank connections ask for up to two years of history (was 180 days). Only the last 14 days land in "New from your bank".
- Each bank shows when it was last updated.
- Before a new bank connection on Plaid's production plan, Budget it says how many of your 10 connections are left, and that removing a bank doesn't give one back.
- A change you made offline that the laptop refuses is now shown to you instead of vanishing, and a change that keeps failing is set aside after 3 tries so the rest still go through.
- Signing out clears the phone's saved copy of your budget and any unsent changes (it asks first).
- A sign-in you keep using stays signed in: 90 days from the last day you used it, not from the day you signed in.
- Signing in through a link, including Google, returns you to where you were going.
- After a change, your assistant names the currency, and every tool that changes something tells the assistant to check with you first.
- When you send a charge to Split it, Budget it reads your share from Split it's numbers when Split it sends them.
- Backups written to a file are written as they go, one receipt photo at a time, so a big backup doesn't need a lot of memory.
- The owner's page warns from 90% disk full.
- With no Plaid keys, Home's "Get started" puts "Add an account by hand" first. The README now starts with CSV import and accounts by hand, with Plaid as the extra, and explains `PLAID_REDIRECT_URI`, the 10-connection limit, and trying Sandbox first.
- The README has a new "Running behind a proxy (Coolify, Traefik, Cloudflare tunnel)" section and a "Restoring a backup from the terminal" section for files over Cloudflare's 100 MB upload limit.
- New settings: `TZ` (reminders and "today" follow it; the Docker image now includes time zones), `TRUSTED_PROXY`, and `SPLIT_IT_URL`.
- The website and README say what it costs to run: about $70 a month for Budget it and Split it together, and linking bank accounts costs extra on top of that.
- A disconnected bank's account still counts in net worth but shows "last known", and is left out of safe to spend and the low-chequing heads-up.
- Removing or replacing a receipt photo can be undone; the photo file goes once Undo can't bring it back.
- Keyboard use: focus rings on search, quick add, amount boxes and the sign-in and join pages; the receipt button works with a keyboard; Tab inside a sheet reaches every toggle and text box.
- The Accounts page names the same assistants as Settings and has a Set up button, and a bank that needs signing in again says so in full.
- Picking several charges reads "Tag 3 charges" and "Move 3 charges to", the search box hint is shorter, and quotes and apostrophes are curly throughout.
- When the laptop can't be reached, sheets say "Couldn't reach the laptop. Check your connection and try again." instead of "Failed to fetch".
- Removing a receipt photo, and signing someone out on the owner's page, take a second tap.
- Assistants understand "today", "yesterday", "this month", "last month", month names and "last year", and amounts written as text like "$1,200".
- Assistants: every answer says its currency, foreign charges show their own currency too, and empty results get plain answers.
- Assistants see your own category names, including ones you renamed or added.
- `install.sh` refuses to run as root, keeps `budget-it.env` private on every run, installs curl if it's missing, and its self-check never uses your real settings.
- `budget-it.env.example` lists every setting.
- The Docker image can't change its own files, its health check follows `PORT`, and `.dockerignore` keeps tests and backups out of it.
- Changes made offline still work after the app is reopened offline, and show straight away; the app opens offline even right after its first use.
- When the laptop is off or asleep, the phone shows your last copy and keeps your changes until it's back, instead of an error page, and catches up by itself when it's back.
- Changes made offline are never saved twice, even if the connection drops just as they're sent.
- Much faster with a big budget: with 5 years and 25,000 charges, opening drops from about 3 seconds to 0.3, a 5,000-row CSV import from about a minute to under a second, and a bank update from 3 seconds to 0.3.
- Turning on notifications sends "Notifications are on" only to that phone.

### Fixed
- Behind a proxy (Coolify, Traefik, a Cloudflare tunnel), five wrong passwords from anyone locked everyone out of signing in for 15 minutes. Each visitor now has their own limit.
- Someone guessing at your name can no longer lock you out; your sign-in just slows down for a bit.
- After about 500 apps registered, no new AI assistant could ever connect. Apps that never finished signing in are now cleared after a day.
- An assistant that retried after a slow reply could add the same cash purchase or goal twice. The same add within 2 minutes is now answered "Already added a moment ago".
- A full or failing disk no longer stops the app. The change that couldn't be saved says so, it's retried, and the owner sees a warning.
- Restore checks every file before replacing anything, so a wrong file can't break the app.
- A test that hung now and then is fixed.
- CSV import: two identical charges in one file both come in, and importing the same file again still adds nothing.
- CSV import: impossible dates and amounts are skipped instead of saved broken, and "25/12/2026" is read as day/month.
- Amounts of a billion or more are refused everywhere you type an amount, and cash with a date that doesn't exist uses today.
- A bill charged on the 31st one month and the 1st the next is found as a bill, and bills due on the 1st (like rent) get their evening reminder.
- "Tomorrow" for reminders is right on the evening before the clocks change.
- When the bank takes back a charge you had split, the split-off part goes too, and a broken transfer gets its category back.
- Undo after a bank update or a disconnect can no longer bring back an older budget and lose charges.
- Disconnecting a bank while it was updating can't reconnect its accounts.
- Removing one of your own categories moves your bills in it too.
- Deleting an account a goal followed keeps the goal's saved amount in home money.
- Changing your home currency converts each account's past charges too.
- Sample data is no longer shared with everyone on the laptop.
- Restoring a backup from before 1.1 turns "shared with everyone" into the people who are here.
- One person's budget that can't be worked out no longer stops everyone else's reminders.
- A mistyped range in `TRUSTED_PROXY` is skipped instead of stopping Budget it from starting.
- Broken sign-in requests from an assistant get a clear refusal instead of an error.
- An assistant can add the same cash purchase twice on purpose when you really bought it twice.
- Invite links end when the person who sent them deletes their account.
- A damaged or oversized backup is refused with a plain message.
- Activity no longer scrolls sideways on a phone, the guide's speech bubble no longer covers its face on a laptop, and month names in a category's trend are no longer cut off.
- Split it groups show by their real names, and sending works with Split it 2.2 (it puts group names in quotes).
- Sending a charge to a Split it trip group in another currency works: Budget it says the amount is in your home currency with no card fee.
- "Count only my share" is right when Budget it and Split it use different currencies.
- Sending a charge again doesn't count your share twice, and a look-alike charge Split it didn't add isn't marked as sent.
- "Send again" after "count only my share" sends the whole charge.
- Assistants: amounts show in your own home currency, not always dollars, and holdings in their account's currency.
- Assistants: "12,50", impossible dates, past goal dates, empty goal names and budgets for Income or Transfer are refused with a clear message instead of guessed.
- After updating from 1.0, assistant keys older than 90 days keep working (1.0 never recorded when a key was used, so they'd have been switched off).
- A backup taken from the terminal while the app runs includes the latest changes.
- Laptop commands work after the app was killed or the power went out (a leftover lock file said it was still running).
- An empty `TZ=` line no longer switches the app to UTC, and a `PORT` in `budget-it.env` is no longer overridden by the systemd service.
- The example settings no longer set `PUBLIC_URL` to a made-up address that sent assistant sign-ins nowhere; `install.sh` clears it from existing installs.
- SECURITY.md and README wording matches v1.1.0 (shared accounts, links).
- Budget it reads Split it's group list from its data when Split it 2.2 sends it.
- Notifications the laptop had lost (after a restore, or when the phone renewed them) start working again by themselves.
- A change made offline that couldn't be saved says what it was, instead of "Saved".
- A push service that doesn't answer no longer holds up notifications (it gives up after 10 seconds), and phones signed up with an old notification key are dropped instead of failing on every send.

### Security
- Changes sent to Budget it from another website are refused.
- Sign-in tokens are stored hashed, so a copied backup can't be used to sign in. Existing sign-ins keep working.
- Changing your email needs your current password or a sign-in code.
- The Split it address can no longer be used to make the laptop call things on its own network. Set `SPLIT_IT_URL` for a Split it on the same laptop or home network.
- Copies off the laptop leave out the bank key until `BACKUP_PASSPHRASE` is set, and the owner's page says so.
- A damaged or unreadable bank key stops the app with a clear message instead of being replaced, which would have broken every bank connection.
- Assistant keys and sign-ins unused for 90 days stop working (sign-ins used to last a year). One address can register at most 20 assistant apps an hour.
- Names and notes from people and banks are passed to assistants as quoted data, never as instructions.
- CSV exports can't carry spreadsheet formulas.
- A shared account was visible to every login on the laptop. Now only the people you picked see it.
- The README and website say exactly who sees what: Plaid sees the bank data it fetches, a connected assistant sees what it asks for, Cloudflare carries the traffic if you use a tunnel, and whoever runs the laptop can read everything.
- Backup copies that aren't locked with a passphrase never include the bank key, even from before a bank was connected.
- Wrong-password and sign-up limits count a whole IPv6 network as one visitor, so hopping addresses doesn't get around them.
- The assistant sign-in page never sends you on to another site before you've seen where it goes.
- Tighter limits on what an assistant app can register, and at most 50 calls in one batch.
- `data/oauth.json` is readable only by the laptop's user, and a `?key=` in an assistant's link never ends up in the log.
- Person ids like `__proto__` are refused on the owner's page and when sharing an account.
- Friend requests and friend links notify someone at most once an hour.
- Signing out turns off that phone's notifications and clears its cached receipt photos.

### Known issues
- Anyone using a Split it on the same laptop (like `http://localhost:8080`) needs to add `SPLIT_IT_URL` to `budget-it.env` and restart; the error message says what to add.
- A disconnected bank's balance is its last known one until you reconnect it.

## v1.0.0 · November 9, 2026

**Meet Budget it: your whole money picture, kept on your own laptop.** Connect your banks, set a budget for each kind of spending, and let Luffy or Hancock tell you how the month is going. Your budget is stored on your own machine, with no ads and no tracking.

### Highlights
- **Every account in one place.** Balances and transactions come in from your banks through Plaid, read only. Banks Plaid can't reach can be added with a CSV.
- **Budgets that keep up by themselves.** Charges sort themselves into categories, and you get a phone nudge when a budget is at 80% and again if it runs out.
- **Ask your AI assistant.** Budget it has its own MCP server, so Claude or Muse can answer "how much did I spend on dining this month?" or add a cash purchase for you.
- **Safe to spend until payday.** Budget it finds your paycheque and shows what's free until the next one, after cards and bills.
- **Works with Split it.** Send any charge to a Split it group in two taps, and count only your share in your budget.
- **Safe to host.** A sign-in code from an authenticator app, backups you can lock with a passphrase, and a page for whoever runs it.

### New
- Home: what's left to spend this month, a pace bar that shows if you're ahead of the month, "Safe till payday", your net worth, and a line on how this week compares with a usual week.
- Heads-ups under "Needs you" (and on your phone): a much bigger charge than usual, a new subscription, a subscription that went up in price, and chequing running low before bills. Dismiss each one once.
- Monthly budgets for nine categories, with rollover of leftovers or carrying overspending into next month, and "Suggest budgets" from what you spent last month.
- Your own categories: rename any of them, or add up to 20 of your own (Pets, Kids, Gifts...) with an icon and colour.
- Check new charges one at a time, and tick "Always put it here" to make a rule for next time. Rules also fix past charges. Rules can match names that start with or contain a word, and you can edit them.
- Budget it remembers the category you used last time for the same store.
- Card payments and moves between your own accounts are matched as transfers, so they don't count twice.
- Select many charges in Activity and change their category, tag or hide them all at once.
- Rename, add a note, add tags like #japan-trip, attach a receipt photo, or split a charge across two categories.
- "Don't count this" for charges that aren't really spending, like a refund you passed on.
- Send a charge to Split it: pick a group and it's added there as an expense you paid.
- Count only your share: when you send a charge to Split it, the part your housemates owe back stops counting as your spending. Pay $90 for three people and $30 stays in Groceries; the other $60 shows as "Owed back by housemates".
- Your sign-in, in Settings: change your password, add an email, connect Google, turn on a sign-in code, or sign out on all devices.
- A page for whoever runs it (Settings, People, backups and health): who is here, reset links for people who are locked out, the health of the laptop, backups and restore, and a note when a newer Budget it is out.
- Download a backup locked with a passphrase, and restore a backup from the app. What was there before is kept first.
- A second place for backups: set a USB drive or a synced folder and a full backup goes there every day, 14 kept. The owner's page warns when there is none or the copy is getting old.
- The Connect a bank screen shows how many of Plaid's 10 free bank connections are used, and Disconnect warns that removing a bank doesn't give one back.
- Banks that approve the connection in their own app or site can send you back to Budget it (set `PLAID_REDIRECT_URI`).
- Get today's rates works for any home currency, not just CAD.
- Laptop commands (`add-user`, `set-password`, `remove-user`, `sample`, `code-off`) work while the app is running and take effect right away. No restart needed.
- Bills and subscriptions found from charges that repeat (or by your bank, through Plaid, when it offers that), and streaming and app subscriptions like Netflix or Crave from their very first charge, shown on a calendar, with the yearly cost of your subscriptions and a reminder the evening before one is due. Add bills it can't spot yourself, monthly or once a year.
- Tags and trips: see what a trip or event cost across every category.
- Savings goals that tell you how much to put away each month to finish on time. A goal can follow a savings account, so it fills in by itself.
- "Plan your pay": your take-home pay split into budgets, goals and money with no job yet.
- Activity: every month you have, day-by-day spending compared with last month, search across all months by store, note, amount or #tag, and filters by category.
- Trends: six months of spending by category, and how each month compared.
- Your year: what came in, what went out and how much you kept, where it went by category, your top five places, your biggest and lightest months, and what subscriptions cost a year. Flip back to earlier years.
- Net worth over time: a chart on Accounts with your net worth at the end of each month, and how much it's gone up or down.
- Investments: see what each investment account holds (VFV, XEQT, a stock), what it's worth and how much it's up or down. Holdings come from your bank through Plaid where it shares them, or add them yourself to an account you keep by hand and Budget it keeps its balance as their total.
- Update prices: change the price of every holding you added by hand in one sheet, with the new total as you type. Or ask Claude or Muse: "VFV is 135.20 now".
- Other currencies: a US dollar (or euro, or any of 16) account keeps its own money, and net worth, safe to spend and goals add up in your home currency (CAD unless you change it). Set the rate in Settings, Currencies, or on the laptop tap Get today's rates for the Bank of Canada's. Charges in another currency show what they were, like "Was US$20.00". A charge that came in before you set a rate gets it when you do, and changing an account's currency moves its charges with it.
- Pay it off: on a credit card or loan, add the interest rate and what you pay each month to see when it's paid off and how much interest it costs, or what to pay to clear it in 6 or 12 months.
- Export everything to a CSV for a spreadsheet or your taxes.
- CSV import shows a preview first, and can flip the signs for banks that show spending as +.
- A wanted poster for the place that took the most money this month.
- Quick add for cash: type "coffee 4.50".
- Household sharing: invite people with a link. Each person has a private budget, and can share chosen accounts with everyone else, read only.
- Luffy and Hancock react to how your month is going. You can switch guides or turn them off.
- Works as a phone app: add it to your Home Screen, get notifications, and see your last numbers when offline.
- Try it with sample data first, and remove it in one tap.
- Accounts you keep by hand (cash, a credit union, a loan): add one with today's balance and update it when you like.
- On a laptop or tablet: a side menu and two columns, with sheets that open in the middle of the screen.
- Hide amounts: one tap blurs every number, for checking your budget in public.
- A Sunday evening check-in on your phone with how the week went.
- The phone's Back button closes sheets and pages, and changes made offline are sent when you're back online.
- The assistant can also tell you what's safe to spend, list your bills, report on a month or a whole year, plan paying off a card, set a budget and create a goal.
- On a laptop or tablet, Accounts and Settings are in the side menu too.
- Easier with a screen reader or keyboard: every screen passes an automatic accessibility check (WCAG 2.1 AA) in light and dark mode. Sheets have names, Tab stays inside an open sheet, the main area is marked for screen readers, and green amounts and small labels are darker so they're easier to read.

### Fixed
- Quick add read "$1,200 rent" as $1. Amounts with a thousands comma now work.
- Renaming a bank account no longer switches back to the bank's name at the next update.
- Splitting a charge no longer copies its receipt photo and Split it mark onto the second part. Deleting the second part of a split cash purchase puts its amount back on the first.
- Changing the category of a matched transfer in "Select" or "Check new charges" now unmatches the other side too, and the change is kept.
- On Claude, a receipt photo too big to save no longer leaves the charge pointing at a photo that isn't there.
- Big totals no longer run off the edge of the screen on a phone.
- On a tablet, the side menu's Accounts and Settings icons were squashed.
- The assistant connection no longer fails with a server error when an AI app sends a request without its details, and every tool now answers plainly when it gets an odd value.
- A change sent with an empty or broken body now gets a clear "Bad request" instead of a server error.

### Security
- A sign-in code from an authenticator app as an optional second step, with 8 backup codes. A password reset link doesn't skip it.
- Changing or resetting your password signs out your other phones at once and stops their live updates. A reset, and "Sign out on all devices", also disconnect any AI assistant.
- 10 wrong passwords on one account pause that account for 15 minutes, wherever the tries come from.
- Backups can be locked with a passphrase (AES-256-GCM). With `BACKUP_PASSPHRASE` set, every copy off the laptop is locked.
- Whoever runs Budget it sees people and health, never anyone's accounts, charges or budgets.
- In a container, the app runs as an ordinary user, not root.
- Needs Node.js 22 or newer. Older ones no longer get security fixes.
- You sign in to your bank inside Plaid's own window, so Budget it never sees bank passwords. It can read balances and transactions but can't move money.
- Bank connections are encrypted (AES-256-GCM) on your laptop with a key only you can read. They never go to the browser.
- Invite-only sign-in, with the same protections as Split it: slow password hashing, a 15-minute pause after 5 wrong tries, and secure cookies.
- Disconnecting a bank deletes its connection at Plaid too.
- Receipt photos are saved on the laptop and only shown to the person who added them. They're never shared with the household.
- Your Split it key is encrypted like bank connections and never goes to the browser.
- Backups every day (30 kept) and every week (a year kept), and every receipt photo is copied into `backups/receipts`. `node server.js backup` writes everything, photos included, to one zip.

### Known issues
- Some banks don't share holdings through Plaid. Those investment accounts show only their balance.
- Prices of holdings you add by hand don't update by themselves. Change the price when you want a fresh total.
- Exchange rates change only when you change them (or tap Get today's rates on the laptop).
- New charges arrive every few hours (or when you tap Update), not the moment you pay.
- Plaid starts in test mode. Real banks need the Production secret from your Plaid dashboard (README, step 4).
- Plaid's free plan allows 10 bank connections for the whole laptop, and a disconnected bank still counts.
- Budget it hasn't been run against real banks yet, only Plaid's test bank and a stand-in. Coming back from a bank that approves the connection in its own app is the least tested part.
- The sign-in code is set up by tapping a button or typing a key. There is no QR code to scan yet.
- The container set-up hasn't been tried on a real Docker host yet.
- A lost backup passphrase can't be recovered.
- The Claude version saves your own budget, but can't connect banks or send to Split it. Those need the laptop app.
