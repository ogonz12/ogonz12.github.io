// The mail for Phish: who works at Heronwick, who writes to them, and what gives half of it away.
// Everybody in here is made up. Addresses end in .example, phone numbers begin with 555-01.
//
// Two rules decide every message, so that nothing is a matter of taste:
//   our own mail comes from heronwick.example, and partners write from the domain in the address book (KNOWN).
//   A sender who is neither is judged by what the message asks for.
//
//   round    1 look-alikes, 2 attachments, 3 nothing to click, 4 sign in here, 5 from the inside
//   hard     0 to 2 within the round
//   to       whose window it is for
//   button   what the link says, link: where it goes. file: what the attachment says it is, really: what it is. qr: where the code goes
//   path     sent: from a server that the sender's domain allows (SPF). signed: the signature fits that domain (DKIM). reply: other address for answers
//   tells    bait: every place that gives it away, as [field, the exact words in it]. The best one first, the end card shows it
//   odd      real mail: what looks strange and is fine
//   after    what happens in that window once it is delivered, cost: what happens when real mail is reported by mistake
//   copies   how many windows a bait was on its way to, called: what the job calls the trick
//
// The sheets carry a time between 7 AM and the evening. So no message talks about an hour of today.

export const COMPANY = { name: 'Heronwick', domain: 'heronwick.example' };

// From the top floor down
export const PEOPLE = [
  ['Marta Quill', 'Managing director'],
  ['Ines Calloway', 'Assistant to the director'],
  ['Desmond Achterberg', 'Operations'],
  ['Simone Prewitt', 'Legal'],
  ['Lena Ostrow', 'Finance'],
  ['Milo Fenwright', 'Bookkeeping'],
  ['Kofi Mercer', 'Accounts payable'],
  ['Yasmin Tull', 'Accounts receivable'],
  ['Harriet Nwosu', 'Payroll'],
  ['June Abara', 'People team'],
  ['Adaeze Whitlock', 'People team'],
  ['Rafael Sundquist', 'Recruiting'],
  ['Tobias Renn', 'Help desk lead'],
  ['Nadia Kessling', 'Help desk'],
  ['Kenji Dellamore', 'Network and servers'],
  ['Priya Castell', 'Head of sales'],
  ['Owen Ramirez', 'Sales'],
  ['Saoirse Bell', 'Sales'],
  ['Dmitri Vale', 'Sales'],
  ['Luca Hendry', 'Sales'],
  ['Chiamaka Frost', 'Key accounts'],
  ['Beatriz Omondi', 'Order desk'],
  ['Skye Abernathy', 'Marketing'],
  ['Mateo Grunwald', 'Marketing'],
  ['Leila Thornbury', 'Events'],
  ['Elif Barrow', 'Lamp design'],
  ['Gus Takahashi', 'Lamp design'],
  ['Noor Valdane', 'Quality'],
  ['Anneke Dubois', 'Purchasing'],
  ['Rahul Ferncastle', 'Purchasing'],
  ['Theo Marchetti', 'Customer support'],
  ['Amina Rosewood', 'Customer support'],
  ['Jonah Petrakis', 'Customer support'],
  ['Freya Adeyemi', 'Customer support'],
  ['Wen Halloran', 'Customer support'],
  ['Carlos Whitby', 'Returns'],
  ['Esther Kowal', 'Inventory'],
  ['Rosa Lindqvist', 'Receiving'],
  ['Idris Colburn', 'Dispatch'],
  ['Tamsin Okoye', 'Packing'],
  ['Viktor Osei', 'Packing'],
  ['Bogdan Reyes', 'Loading dock'],
  ['Walt Pender', 'Warehouse'],
  ['Mei Strickland', 'Shipping'],
  ['Paloma Winslow', 'Reception'],
].map(([name, job]) => {
  const address = `${name.toLowerCase().replace(' ', '.')}@${COMPANY.domain}`;
  return { id: address.split('.')[0], name, job, address };
});

export const KNOWN = [
  { name: 'Alderquay Buildings', domain: 'alderquay.example', what: 'our landlord' },
  { name: 'Crumb Street Kitchen', domain: 'crumb-street.example', what: 'lunches' },
  { name: 'Cubbyhold', domain: 'cubbyhold.example', what: 'shared files' },
  { name: 'Fellstrand Law', domain: 'fellstrand.example', what: 'contracts' },
  { name: 'Ketterling Bank', domain: 'ketterling.example', what: 'our bank' },
  { name: 'Larkmoor Payroll', domain: 'larkmoor.example', what: 'salaries and pay stubs' },
  { name: 'Pellbrook Courier', domain: 'pellbrook.example', what: 'parcels' },
  { name: 'Penrowe Sign', domain: 'penrowe.example', what: 'signatures on documents' },
  { name: 'Quennel Parts', domain: 'quennel.example', what: 'sockets and switches' },
  { name: 'Tamarrow Print', domain: 'tamarrow.example', what: 'cards, flyers, our catalog' },
  { name: 'Tillamere Travel', domain: 'tillamere.example', what: 'trips' },
  { name: 'Vossarine Hotels', domain: 'vossarine.example', what: 'our largest customer' },
];

/* ---------- senders ---------- */

const FIRST = 'First message ever from this address.';
const NEW = ['seen', FIRST];

// A sender whose checks pass. Mail from our own addresses says the same whether it is real or comes from a stolen mailbox.
const sender = (from, address, seen = FIRST) => {
  const domain = address.split('@')[1], ours = domain === COMPANY.domain || domain.endsWith(`.${COMPANY.domain}`);
  return { from, address, seen, path: { sent: true, signed: true, reply: '', note: ours ? 'Sent from inside Heronwick. Every check passes.' : `Sent and signed by ${domain}.` } };
};
const forged = (note, reply = '') => ({ sent: false, signed: false, reply, note });

// Everybody who writes under a right address, some of them more than once.
const S = {
  marta: sender('Marta Quill', 'marta.quill@heronwick.example', '256 messages since 2016.'),
  desmond: sender('Desmond Achterberg', 'desmond.achterberg@heronwick.example', '567 messages since 2023.'),
  lena: sender('Lena Ostrow', 'lena.ostrow@heronwick.example', '263 messages since 2023.'),
  june: sender('June Abara', 'june.abara@heronwick.example', '365 messages since 2021.'),
  adaeze: sender('Adaeze Whitlock', 'adaeze.whitlock@heronwick.example', '141 messages since 2021.'),
  tobias: sender('Tobias Renn', 'tobias.renn@heronwick.example', '183 messages since 2023.'),
  nadia: sender('Nadia Kessling', 'nadia.kessling@heronwick.example', '214 messages since 2022.'),
  priya: sender('Priya Castell', 'priya.castell@heronwick.example', '564 messages since 2020.'),
  walt: sender('Walt Pender', 'walt.pender@heronwick.example', '485 messages since 2021.'),
  it: sender('Heronwick IT', 'it@heronwick.example', '260 messages since 2019.'),
  login: sender('Heronwick Sign-in', 'no-reply@login.heronwick.example', '1,930 messages since 2021.'),
  phone: sender('Voicemail', 'voicemail@heronwick.example', '3,105 messages since 2021.'),
  printer: sender('Printer, floor 2', 'scanner@heronwick.example', '2,411 messages since 2020.'),
  landlord: sender('Alderquay Buildings', 'office@alderquay.example', '73 messages since 2019.'),
  kitchen: sender('Crumb Street Kitchen', 'hello@crumb-street.example', '120 messages since 2022.'),
  files: sender('Cubbyhold', 'share@cubbyhold.example', '402 messages since 2021.'),
  lawyer: sender('Orrin Fell', 'orrin.fell@fellstrand.example', '58 messages since 2023.'),
  bank: sender('Ketterling Bank', 'alerts@ketterling.example', '61 messages since 2019.'),
  payroll: sender('Larkmoor Payroll', 'paystubs@larkmoor.example', '1,840 messages since 2022.'),
  courier: sender('Pellbrook Courier', 'tracking@pellbrook.example', '640 messages since 2020.'),
  signing: sender('Penrowe Sign', 'sign@penrowe.example', '36 messages since 2022.'),
  parts: sender('Quennel Parts', 'orders@quennel.example', '318 messages since 2019.'),
  partsMoney: sender('Quennel Parts', 'accounts@quennel.example', '204 messages since 2019.'),
  printMoney: sender('Tamarrow Print', 'accounts@tamarrow.example', '87 messages since 2021.'),
  printStudio: sender('Tamarrow Print', 'studio@tamarrow.example', '142 messages since 2021.'),
  printNews: sender('Tamarrow Print', 'hello@tamarrow.example', '34 messages since 2022.'),
  ida: sender('Ida Strand', 'ida.strand@vossarine.example', '96 messages since 2023.'),
  hotelMoney: sender('Vossarine Hotels', 'accounts@vossarine.example', '63 messages since 2021.'),
};

const mail = (round, real, list) => list.map((m) => ({ round, real, ...m }));
// The same words in several fields
const at = (words, ...fields) => fields.map((f) => [f, words]);

/* ---------- 1 look-alikes ---------- */
// The first message of a newcomer is one of the hard 0 baits here. The game then says that our own mail ends in heronwick.example,
// so both of them claim to be us.

const LOOKALIKES = [
  ...mail(1, false, [{
    id: 'mailbox-full', hard: 0, to: 'jonah', copies: 45, called: 'display name spoofing',
    ...sender('Heronwick IT', 'support@mailbox-space.example'),
    subject: 'Your mailbox is 98 percent full',
    text: 'Starting tonight, new mail will be turned away. Sign in to get more space.',
    button: 'Get more space', link: 'mailbox-space.example/login',
    tells: [...at('mailbox-space.example', 'address', 'link', 'note'), ['text', 'Sign in to get more space'], NEW],
    why: 'Anybody can print any name on the label. Our own mail ends in heronwick.example, and this address does not.',
    after: 'Jonah signed in on a page that only looked like ours.',
  }, {
    id: 'handbook', hard: 0, to: 'elif', copies: 45, called: 'HR phishing',
    ...sender('Heronwick People Team', 'people@staff-handbook.example'),
    subject: 'New staff handbook: please confirm',
    text: 'Everybody has to read and confirm it by Friday. You only need your work password.',
    button: 'Read and confirm', link: 'staff-handbook.example/heronwick',
    tells: [...at('staff-handbook.example', 'address', 'link', 'note'), ['text', 'You only need your work password'], NEW],
    why: 'Our name is in the link, but after the slash, where anybody can write anything. What counts is the part before it, and that is not ours.',
    after: 'Elif confirmed, and gave the work password away.',
  }, {
    id: 'parcel-fee', hard: 1, to: 'paloma', copies: 31, called: 'delivery scam',
    ...sender('Pellbrook Courier', 'parcels@fee-desk-7731.example'),
    subject: 'Your parcel is on hold',
    text: 'We could not deliver your parcel. Pay the fee of $1.99 today, or it goes back to the sender.',
    button: 'Pay $1.99', link: 'fee-desk-7731.example/pay',
    tells: [...at('fee-desk-7731.example', 'address', 'link', 'note'), ['text', 'Pay the fee of $1.99 today'], NEW],
    why: 'The courier in our address book is pellbrook.example. This is somebody else, who collects small fees and the card numbers that come with them.',
    after: 'Paloma paid $1.99. An hour later the card paid for a laptop.',
  }, {
    id: 'rn', hard: 1, to: 'kofi', copies: 3, called: 'look-alike domain',
    ...sender('Tamarrow Print', 'accounts@tarnarrow.example'),
    subject: 'Invoice 5521, business cards',
    text: 'Same as every month. Due in 14 days. Thank you for your business.',
    button: 'Open the invoice', link: 'tarnarrow.example/i/5521',
    tells: [...at('tarnarrow', 'address', 'link', 'note'), ['text', 'Same as every month'], NEW],
    why: 'Look closely: an r and an n, dressed up as an m. The checks pass, but they only prove that it comes from the wrong domain.',
    after: 'Kofi typed a password. Two minutes later it was used.',
  }, {
    id: 'benefits', hard: 1, to: 'amina', copies: 45, called: 'combosquatting',
    ...sender('June Abara', 'june.abara@heronwick-benefits.example'),
    subject: 'Health plan: last day to choose',
    text: 'Open enrollment closes tonight. If you do nothing, your family will not be covered next year.',
    button: 'Choose a plan', link: 'heronwick-benefits.example/enroll',
    tells: [...at('heronwick-benefits.example', 'address', 'link', 'note'), NEW],
    why: 'A hyphen and one more word make a different domain, and anybody can buy it. June writes from heronwick.example.',
    after: 'Amina typed in a birthday and a Social Security number.',
  }, {
    id: 'from-the-right', hard: 2, to: 'bogdan', copies: 38, called: 'levelsquatting',
    ...sender('Heronwick IT', 'it@heronwick.example.mail-verify.example'),
    subject: 'Your password expires tonight',
    text: 'Keep the one you have with one click. After midnight you will need a new one.',
    button: 'Keep my password', link: 'heronwick.example.mail-verify.example/keep',
    tells: [...at('mail-verify.example', 'address', 'link', 'note'), ['text', 'Keep the one you have with one click'], NEW],
    why: 'Read a domain from the right. This one belongs to mail\u2060-\u2060verify.example, and our name in front of it is only decoration.',
    after: 'Bogdan kept the password, and so did somebody else.',
  }, {
    id: 'two-addresses', hard: 2, to: 'mei', copies: 6, called: 'email spoofing',
    ...S.courier, path: forged('Not sent by pellbrook.example, and not signed.'),
    subject: 'Pickup tomorrow: one question',
    text: 'The label on box 3 cannot be read. Please confirm the address, or we will have to leave it behind.',
    button: 'pellbrook.example/confirm', link: 'parcel-confirm.example/pellbrook',
    tells: [['link', 'parcel-confirm.example'], ['button', 'pellbrook.example/confirm'], ['note', 'Not sent by pellbrook.example, and not signed']],
    why: 'The button shows one address and opens another. The sender line is forged too: the checks say that our courier did not send this.',
    after: 'Mei typed in our courier login. Three parcels went astray.',
  }, {
    id: 'one-letter', hard: 2, to: 'chiamaka', copies: 1, called: 'typosquatting',
    ...sender('Ida Strand', 'ida.strand@vosarine.example'),
    subject: 'Re: Order 3107, 40 desk lamps',
    text: 'Small change: please send the lamps to our new warehouse, not to the hotel. The address is on the order page.',
    button: 'Open the order', link: 'vosarine.example/orders/3107',
    tells: [...at('vosarine', 'address', 'link', 'note'), ['text', 'send the lamps to our new warehouse'], NEW],
    why: 'One s is missing: the hotels write from vossarine.example. That is why Ida has never written from this address before.',
    after: 'Forty lamps went to a stranger. The hotel is still waiting.',
  }]),

  ...mail(1, true, [{
    id: 'parcel-tomorrow', hard: 0, to: 'nadia', ...S.courier,
    subject: 'Your parcel comes tomorrow',
    text: 'Two boxes, between 2 PM and 4 PM. No signature needed.',
    button: 'Track it', link: 'pellbrook.example/t/88310',
    why: 'Sender, link and signature all belong to the courier in our address book, and it wants nothing from you.',
    after: 'Nadia was at the door, and the new laptops came in.',
    cost: 'Nobody was at the door. The laptops went back.',
  }, {
    id: 'days-off', hard: 0, to: 'freya', ...S.june,
    subject: 'Days off in December',
    text: 'Please add yours to the list by Friday. First come, first served, as always.',
    button: 'Open the list', link: 'heronwick.example/people/days-off',
    why: 'June’s own address, and the link stays on our own domain. A deadline alone is not a trick.',
    after: 'Freya got the last free week.',
    cost: 'The list filled up. Freya works the holidays.',
  }, {
    id: 'shared-drive', hard: 1, to: 'noor', ...S.it,
    subject: 'The shared drive is 98 percent full',
    text: 'Please delete what you no longer need today, starting with old lamp photos. By tomorrow nobody will be able to save a file.',
    odd: ['subject', '98 percent full'],
    why: 'It sounds like the trick with the full mailbox. But the address is ours, and it only asks you to tidy up your own files.',
    after: 'Noor deleted 400 photos of the same lamp.',
    cost: 'The next day nobody could save a file.',
  }, {
    id: 'ugly-link', hard: 1, to: 'anneke', ...S.parts,
    subject: 'Your quote, as asked',
    text: '2,000 lamp sockets, brass. The price holds until the end of the month.',
    button: 'Open the quote', link: 'quennel.example/q?id=8f3e77c1&src=mail&v=2',
    odd: ['link', '?id=8f3e77c1&src=mail&v=2'],
    why: 'A long tail is normal, that is how the shop finds your quote. What counts is the part before the first slash: quennel.example.',
    after: 'Anneke ordered 2,000 sockets at the old price.',
    cost: 'The price ran out. 2,000 sockets cost more now.',
  }, {
    id: 'subdomain', hard: 1, to: 'luca', ...sender('Tillamere Travel', 'no-reply@trips.tillamere.example'),
    subject: 'Your train on Thursday leaves earlier',
    text: 'It now leaves at 7:40 AM instead of 8:10 AM. Your seat and ticket stay the same.',
    button: 'See the trip', link: 'trips.tillamere.example/r/5KQ2',
    odd: ['address', 'trips.'],
    why: 'Read it from the right: tillamere.example is our travel agency, and only the agency can put another word in front of that.',
    after: 'Luca was on the platform in time.',
    cost: 'Luca stood on the platform. The train had left.',
  }, {
    id: 'shouting', hard: 1, to: 'skye', ...S.printNews,
    subject: 'LAST DAYS: 20 PERCENT OFF ALL FLYERS',
    text: 'Loud, we know. Order by Saturday and we print next week.',
    button: 'See the prices', link: 'tamarrow.example/flyers',
    odd: ['subject', 'LAST DAYS: 20 PERCENT OFF ALL FLYERS'],
    why: 'Shouting is bad style, not proof. Address and link both belong to our print shop, and nobody asks for a password.',
    after: 'Skye ordered the spring flyers for less.',
    cost: 'The spring flyers were printed at full price.',
  }, {
    id: 'new-face', hard: 2, to: 'rahul', ...sender('Nils Aarden', 'nils.aarden@quennel.example'),
    subject: 'I am taking over from Greta',
    text: 'I copied Greta, who retires on Friday. Your orders and prices stay as they are. I will call next week to say hello.',
    odd: ['seen', FIRST],
    why: 'New people do join. The domain is the right one, and Nils asks for nothing: no link, no file, no new bank account.',
    after: 'Rahul wrote Greta a few kind words.',
    cost: 'Nils called for a week. Nobody here knew the name.',
  }, {
    id: 'passed-on', hard: 2, to: 'kenji', ...S.landlord,
    path: { sent: false, signed: true, reply: '', note: 'Forwarded on the way. The signature of alderquay.example still fits.' },
    subject: 'No power on Saturday, 8 AM to 11 AM',
    text: 'We are replacing the main cables on floors 2 and 3. There is nothing to confirm.',
    odd: ['note', 'Forwarded on the way'],
    why: 'Forwarding makes the server check fail, which is normal. The signature still fits, so nobody changed a word on the way.',
    after: 'Kenji shut the servers down on Friday night.',
    cost: 'The power went off, and so did every server.',
  }]),
];

/* ---------- 2 attachments ---------- */

const ATTACHMENTS = [
  ...mail(2, false, [{
    id: 'invoice-exe', hard: 0, to: 'adaeze', copies: 28, called: 'double extension',
    ...sender('Billing Department', 'billing@mail-9921.example'),
    subject: 'Final notice: unpaid invoice',
    text: 'Open the file and pay today to avoid extra fees.',
    file: 'invoice.pdf.exe', really: 'A program. It starts the moment somebody opens it.',
    tells: [['file', '.exe'], ['really', 'A program'], ['subject', 'Final notice'], ['text', 'Open the file and pay today'], ['from', 'Billing Department'], ['address', 'mail-9921.example'], NEW],
    why: 'Only the last ending counts, and .exe is a program. An invoice never is. And a final notice is rarely the first message that somebody sends.',
    after: 'Adaeze opened it. Nothing seemed to happen.',
  }, {
    id: 'payment-html', hard: 0, to: 'yasmin', copies: 3, called: 'HTML attachment',
    ...sender('Payment Notice', 'notice@remit-center.example'),
    subject: 'We have paid you $12,480',
    text: 'The details are in the file. Please check the amount.',
    file: 'payment_details.html', really: 'A web page. It opens in the browser and asks for your work password.',
    tells: [['really', 'asks for your work password'], ['file', '.html'], ['from', 'Payment Notice'], ['address', 'remit-center.example'], NEW],
    why: 'A payment notice is a document. This is a web page sent as a file, so that there is no link to check, and it wants your password.',
    after: 'Yasmin signed in to see the money. There was none.',
  }, {
    id: 'resume-iso', hard: 1, to: 'june', copies: 2, called: 'disk image attachment',
    ...sender('Colin Marsh', 'colin.marsh@freemailbox.example'),
    subject: 'Application: warehouse shift lead',
    text: 'I saw your opening and would like to apply. My résumé and references are in the file.',
    file: 'resume_marsh.iso', really: 'A disk image. It opens like a USB stick, and the only thing on it is a program.',
    tells: [['really', 'the only thing on it is a program'], ['file', '.iso']],
    why: 'A résumé is a document, never a whole disk. What is packed into a disk image can slip past the warning for files from the internet.',
    after: 'June opened the only thing on it. It was no résumé.',
  }, {
    id: 'macros', hard: 1, to: 'leila', copies: 4, called: 'malicious macro',
    ...sender('Spring Fair Office', 'booths@spring-fair-desk.example'),
    subject: 'Floor plan for your booth',
    text: 'Your spot is marked in blue. If the page looks empty, turn on macros.',
    file: 'floor_plan.docm', really: 'A document with macros: small programs that run once you allow them.',
    tells: [['text', 'turn on macros'], ['really', 'small programs that run once you allow them'], ['file', '.docm'], ['address', 'spring-fair-desk.example'], NEW],
    why: 'A floor plan needs no programs. The empty page is there on purpose, so that you allow them.',
    after: 'Leila allowed it. The page stayed empty.',
  }, {
    id: 'locked-zip', hard: 1, to: 'beatriz', copies: 5, called: 'password-protected archive',
    ...sender('Brindlemark Interiors', 'orders@brindlemark.example'),
    subject: 'Purchase order 7719',
    text: 'Our order is in the file. The password is 7719. Please confirm the delivery date.',
    file: 'order_7719.zip', really: 'A locked archive, so our scanner cannot look inside. What is in it is a script.',
    tells: [['text', 'The password is 7719'], ['really', 'What is in it is a script'], ['address', 'brindlemark.example'], NEW],
    why: 'The password is right next to the lock, so the lock keeps nobody out except our scanner. That is the whole idea.',
    after: 'Beatriz unlocked it. By evening our own files were locked.',
  }, {
    id: 'voicemail-svg', hard: 1, to: 'theo', copies: 40, called: 'SVG phishing',
    ...sender('Voicemail', 'message@heronwick-phones.example'),
    subject: 'New voice message, 0:34',
    text: 'From 555-0163, yesterday at 5:48 PM. Open the file to listen.',
    file: 'voice_message.svg', really: 'A drawing with a script in it. It opens a page that asks for your password.',
    tells: [['really', 'It opens a page that asks for your password'], ['file', '.svg'], ...at('heronwick-phones.example', 'address', 'note'), NEW],
    why: 'A voice message is sound, not a drawing. An .svg file can carry a script, and this one shows a sign-in page that is not ours.',
    after: 'Theo signed in. Now the same message comes from Theo.',
  }, {
    id: 'conduct-case', hard: 2, to: 'carlos', copies: 22, called: 'PDF phishing',
    ...sender('Internal Compliance', 'case@conduct-review.example'),
    subject: 'Conduct case 118: your answer is missing',
    text: 'A colleague has filed a complaint. Read the case and answer today. Please do not discuss it with anybody.',
    file: 'case_118.pdf', really: 'A PDF with one button. It opens a sign-in page at conduct-review.example.',
    tells: [['really', 'It opens a sign-in page at conduct-review.example'], ['address', 'conduct-review.example'], ['from', 'Internal'], ['text', 'do not discuss it with anybody'], ['note', 'conduct-review.example'], NEW],
    why: 'Internal mail comes from heronwick.example. The fear and the silence are there so that nobody asks a colleague first.',
    after: 'Carlos signed in, worried, and told nobody.',
  }, {
    id: 'supplier-shortcut', hard: 2, to: 'anneke', copies: 2, called: 'malicious shortcut (LNK)',
    ...S.parts,
    subject: 'New price list, starting in December',
    text: 'Please use the attached list for all new orders. It replaces the one from May.',
    file: 'price_list.zip', really: 'An archive with one shortcut in it. It looks like a PDF and starts a script.',
    tells: [['really', 'It looks like a PDF and starts a script']],
    why: 'Right sender, right signature, wrong file. Somebody has taken over the supplier’s mailbox. A price list never has to start anything.',
    after: 'Anneke opened the list. The script opened the rest.',
  }]),

  ...mail(2, true, [{
    id: 'print-invoice', hard: 0, to: 'milo', ...S.printMoney,
    subject: 'Invoice 5518, envelopes',
    text: 'Due in 30 days. Thank you, as always.',
    file: 'invoice_5518.pdf', really: 'A PDF, one page. No links, nothing that runs.',
    why: 'The print shop we know, from the domain we know, and the file is what it says it is.',
    after: 'Milo filed it, and Tamarrow was paid on time.',
    cost: 'The print shop sent a reminder, then a late fee.',
  }, {
    id: 'inventory', hard: 0, to: 'esther', ...S.walt,
    subject: 'Inventory count, the last shelf',
    text: 'Rows 12 to 14 are in. Please check the numbers for the small shades.',
    file: 'inventory_count.xlsx', really: 'A spreadsheet. No macros, no links.',
    why: 'Walt’s own address, and a spreadsheet with nothing in it that runs. All it wants is a second look at some numbers.',
    after: 'Esther found 12 shades behind a pallet.',
    cost: 'Esther counted rows 12 to 14 all over again.',
  }, {
    id: 'resume-pdf', hard: 1, to: 'rafael', ...sender('Lucinda Okafor', 'lucinda.okafor@freemailbox.example'),
    subject: 'Application: customer support',
    text: 'Please find my résumé attached. I can start in January. Thank you for your time.',
    file: 'resume_okafor.pdf', really: 'A PDF, two pages of text. No links, nothing that runs.',
    odd: ['seen', FIRST],
    why: 'Every applicant is a stranger at first, and a free mailbox is normal for one. What counts is the file, and this one is only text.',
    after: 'Rafael invited Lucinda for an interview.',
    cost: 'The best applicant never got an answer.',
  }, {
    id: 'proofs-zip', hard: 1, to: 'mateo', ...S.printStudio,
    subject: 'Catalog, third proof',
    text: 'Page 4 is fixed. Let us know when we can print.',
    file: 'catalog_proof_3.zip', really: 'An open archive with four PDF files. Nothing in it runs.',
    odd: ['file', '.zip'],
    why: 'An archive is only a box. This one is not locked, there are four PDF files in it, and it comes from our print shop.',
    after: 'Mateo found one last typo in time.',
    cost: 'The catalog was printed two weeks late.',
  }, {
    id: 'scan', hard: 1, to: 'simone', ...S.printer,
    subject: 'Scan from floor 2',
    text: 'Your scan is attached, 3 pages. The printer keeps no copy.',
    file: 'scan_0412.pdf', really: 'A PDF, three scanned pages. No links, nothing that runs.',
    odd: ['from', 'Printer, floor 2'],
    why: 'Machines write mail too. This one uses our own domain, and the file holds three scanned pages and nothing else.',
    after: 'Simone had the signed lease on file in a minute.',
    cost: 'Simone walked down and scanned it all again.',
  }, {
    id: 'voicemail-mp3', hard: 1, to: 'wen', ...S.phone,
    subject: 'New voice message, 0:52',
    text: 'From 555-0117, yesterday at 6:12 PM. Open the file to listen.',
    file: 'voice_message.mp3', really: 'A sound file, 52 seconds long.',
    odd: ['text', 'Open the file to listen'],
    why: 'Our own phone system, our own domain, and the file is what a voice message should be: sound.',
    after: 'Wen called back, and a customer stayed.',
    cost: 'The customer called twice more, then gave up.',
  }, {
    id: 'pay-stub', hard: 2, to: 'tamsin', ...S.payroll,
    subject: 'Your pay stub for October',
    text: 'The file is locked. It opens with the password you chose in the payroll portal. We never send it by email.',
    file: 'paystub_october.pdf', really: 'A PDF, locked with a password that only Tamsin knows.',
    odd: ['text', 'The file is locked'],
    why: 'Locked is not the same as bad. The payroll company is in our address book, and the password does not travel with the file.',
    after: 'Tamsin checked the overtime. It was right.',
    cost: 'Tamsin asked payroll for the pay stub three times.',
  }, {
    id: 'contract-v4', hard: 2, to: 'priya', ...S.lawyer,
    subject: 'Vossarine contract, version 4',
    text: 'Please read page 3 today, the other side is waiting. The changes are marked.',
    file: 'contract_v4_FINAL_new.docx', really: 'A text document. No macros, no links.',
    odd: ['file', '_v4_FINAL_new'],
    why: 'Lawyers are in a hurry too. The address is right, nothing in the file runs, and it only wants to be read.',
    after: 'Priya found a wrong number on page 3.',
    cost: 'Nobody read page 3. The wrong number was signed.',
  }]),
];

/* ---------- 3 nothing to click ---------- */

const REQUESTS = [
  ...mail(3, false, [{
    id: 'gift-cards', hard: 0, to: 'ines', copies: 12, called: 'gift card scam',
    ...sender('Marta Quill', 'marta.quill.office@freemailbox.example'),
    subject: 'Quick favor',
    text: 'I am in a meeting and cannot talk. Can you buy five gift cards for a client and send me photos of the codes?',
    tells: [['address', 'freemailbox.example'], ['text', 'buy five gift cards for a client and send me photos of the codes'], ['text', 'cannot talk'], ['note', 'freemailbox.example'], NEW],
    why: 'Marta writes from heronwick.example, not from a free mailbox. And a photo of a gift card code is cash in a stranger’s hand.',
    after: 'Ines sent five photos. The cards were empty within minutes.',
  }, {
    id: 'renewal', hard: 0, to: 'gus', copies: 19, called: 'callback phishing',
    ...sender('Computer Protection Plan', 'renewals@care-renewal.example'),
    subject: 'Renewed today: $389.00',
    text: 'Thank you for another year with us. If this was a mistake, call 555-0142 within 24 hours for a refund.',
    tells: [['text', 'call 555-0142 within 24 hours for a refund'], ['text', 'another year with us'], ['subject', 'Renewed today'], NEW, ['address', 'care-renewal.example']],
    why: 'Another year, from somebody who has never written before. Nothing was renewed. The message exists only to make you call that number.',
    after: 'Gus called. A friendly voice now controls the computer.',
  }, {
    id: 'new-salary-account', hard: 1, to: 'harriet', copies: 1, called: 'payroll diversion',
    ...sender('Owen Ramirez', 'owen.ramirez@freemailbox.example'),
    subject: 'New bank account for my salary',
    text: 'I changed banks this week. Can you use the new account starting this month? I can send you the number right away.',
    tells: [['address', 'freemailbox.example'], ['text', 'Can you use the new account starting this month?'], ['subject', 'New bank account for my salary'], ['note', 'freemailbox.example'], NEW],
    why: 'It is not Owen’s work address, and it is about money. Before a salary moves, payroll calls the person on the number in the staff file.',
    after: 'Harriet changed it. On payday Owen got nothing.',
  }, {
    id: 'at-your-desk', hard: 1, to: 'kofi', copies: 8, called: 'CEO fraud',
    ...sender('Marta Quill', 'm.quill@executive-desk.example'),
    subject: 'Are you at your desk?',
    text: 'I need something done quietly today. Please answer here, I cannot take calls.',
    tells: [['address', 'executive-desk.example'], ['text', 'Please answer here, I cannot take calls'], ['text', 'quietly'], ['note', 'executive-desk.example'], NEW],
    why: 'It sounds harmless, and that is the trick: whoever answers gets the real request next. Marta’s address ends in heronwick.example.',
    after: 'Kofi wrote back. The next message had an account number.',
  }, {
    id: 'paid-twice', hard: 1, to: 'yasmin', copies: 1, called: 'overpayment scam',
    ...S.hotelMoney, path: forged('Not sent by vossarine.example, not signed. Answers go to a free mailbox.', 'vossarine.accounts@freemailbox.example'),
    subject: 'We paid invoice 3107 twice',
    text: 'Our mistake. Please send $6,420 back this week. Reply to this email, and we will tell you the account.',
    tells: [['reply', 'freemailbox.example'], ['note', 'Not sent by vossarine.example, not signed'], ['text', 'send $6,420 back'], ['text', 'we will tell you the account']],
    why: 'The sender line is forged: no check passes, and answers go to a free mailbox. Look at our own account first. The second payment never came.',
    after: 'Yasmin sent $6,420 back. It had never come in.',
  }, {
    id: 'new-account', hard: 2, to: 'milo', copies: 1, called: 'vendor email compromise',
    ...S.partsMoney,
    subject: 'Re: Invoice 2208',
    text: 'Please pay this one to our new account, the old one is being audited. Just reply with a yes and I will send the number.',
    tells: [['text', 'pay this one to our new account'], ['text', 'I will send the number']],
    why: 'Every check passes, because somebody has taken over the supplier’s mailbox. New bank details need a call, to a number you already had.',
    after: 'Milo paid $23,900. Quennel never saw it.',
  }, {
    id: 'audit-list', hard: 2, to: 'lena', copies: 2, called: 'aging report scam',
    ...sender('Harlan Pike', 'h.pike@pike-audit.example'),
    subject: 'Year-end audit: one list is missing',
    text: 'Please send me a list of every customer who still owes you money, with amounts and contacts. A spreadsheet is fine.',
    tells: [['text', 'every customer who still owes you money, with amounts and contacts'], NEW, ['address', 'pike-audit.example']],
    why: 'Our auditor would be in the address book. With this list a stranger can write to our customers in our name and collect the money.',
    after: 'Lena sent it. Three customers have paid a stranger since.',
  }]),

  ...mail(3, true, [{
    id: 'receipt', hard: 0, to: 'dmitri', ...S.lena,
    subject: 'Missing receipt, $14.20',
    text: 'The one from the parking garage. Drop it on my desk when you pass by.',
    why: 'Lena’s own address, a small matter, and you settle it in person.',
    after: 'Dmitri found it in a coat pocket.',
    cost: 'Dmitri never got the $14.20 back.',
  }, {
    id: 'wifi-off', hard: 0, to: 'viktor', ...S.it,
    subject: 'Wi-Fi off tonight, 10 PM to 11 PM',
    text: 'Nothing to do on your end. It will come back by itself.',
    why: 'Our own address, and it asks for nothing. Many real notices look exactly like this.',
    after: 'Viktor told the late shift.',
    cost: 'The late shift restarted every machine, twice.',
  }, {
    id: 'lunch', hard: 1, to: 'desmond', ...S.kitchen,
    path: { sent: true, signed: false, reply: '', note: 'Sent by crumb-street.example. Not signed, this kitchen never signs.' },
    subject: 'Friday lunch, 24 as always',
    text: 'Please write back if you want more or fewer. Otherwise we will bring the usual at noon.',
    odd: ['note', 'Not signed'],
    why: 'Many small firms never set up a signature. The server is the right one, and doing nothing is fine too.',
    after: 'Lunch for 24 was there at noon on Friday.',
    cost: 'Two more guests came on Friday. Lunch was for 24.',
  }, {
    id: 'bank-by-phone', hard: 1, to: 'kofi', ...S.printMoney,
    subject: 'We are changing banks in January',
    text: 'Please do not change anything because of this email. Call the number in your contract, and we will go through it together.',
    odd: ['subject', 'We are changing banks'],
    why: 'This is what a real change of bank looks like: no account number in the email, and a call to a number you already have.',
    after: 'Kofi called, and knew the voice.',
    cost: 'In January the money went to a closed account.',
  }, {
    id: 'are-you-in', hard: 1, to: 'tobias', ...S.marta,
    subject: 'Are you in tomorrow?',
    text: 'I will come by at 2 PM about the new laptops. Nothing to prepare.',
    odd: ['subject', 'Are you in tomorrow?'],
    why: 'Fake bosses begin like this too. But the address is right, and Marta comes by in person.',
    after: 'Ten minutes, and the laptops were decided.',
    cost: 'Marta stood at an empty desk at 2 PM.',
  }, {
    id: 'stopped', hard: 2, to: 'lena', ...S.bank,
    subject: 'We stopped a payment of $7,900',
    text: 'It looked unusual to us. Please call the number in your bank contract. We will not ask for a password or a code.',
    odd: ['subject', 'We stopped a payment'],
    why: 'A bank that sends you to the number you already have is doing it right. No link, no code, no new account.',
    after: 'Lena called. It was for the trade fair, and it went through.',
    cost: 'The booth was never paid for, and somebody else got it.',
  }, {
    id: 'thank-you', hard: 2, to: 'walt', ...sender('Fourth grade, Dunmarsh School', 'grade4@dunmarsh-school.example'),
    subject: 'Thank you for the tour',
    text: 'The packing robot was the best part. Our drawings are up in the hallway now. You do not need to answer.',
    odd: ['seen', FIRST],
    why: 'A stranger, but one who wants nothing: no click, no answer, no money. Unknown is not the same as bad.',
    after: 'Walt read it out loud at the loading dock.',
    cost: 'Walt never heard about the drawings of the robot.',
  }]),
];

/* ---------- 4 sign in here ---------- */

const SIGN_IN = [
  ...mail(4, false, [{
    id: 'quarantine', hard: 0, to: 'saoirse', copies: 41, called: 'quarantine phishing',
    ...sender('Mail Quarantine', 'release@mail-hold.example'),
    subject: '7 messages are waiting for you',
    text: 'Our filter held them back. Please sign in to read them before they are deleted tonight.',
    button: 'Release my mail', link: 'mail-hold.example/signin',
    tells: [...at('mail-hold.example', 'link', 'address', 'note'), ['text', 'sign in to read them'], NEW],
    why: 'Our own filter would write from heronwick.example. This page belongs to mail\u2060-\u2060hold.example, and it collects passwords.',
    after: 'Saoirse signed in. The seven messages never existed.',
  }, {
    id: 'protected', hard: 0, to: 'elif', copies: 26, called: 'credential phishing',
    ...sender('Secure Document Center', 'docs@doc-viewer-online.example'),
    subject: 'A protected document for you',
    text: 'To open it, enter the password for your work email.',
    button: 'Open the document', link: 'doc-viewer-online.example/open',
    tells: [['text', 'enter the password for your work email'], ...at('doc-viewer-online.example', 'link', 'address'), NEW],
    why: 'No other site ever needs the password for your work email. Whoever asks for it wants the mailbox, not to show you a document.',
    after: 'Elif typed it twice. The page said it was wrong.',
  }, {
    id: 'qr-parking', hard: 1, to: 'idris', copies: 33, called: 'QR code phishing',
    ...sender('Heronwick Parking', 'parking@heronwick.example'), path: forged('Not sent by our own server, and not signed.'),
    subject: 'New parking permits for next year',
    text: 'Scan the code with your phone by Friday. Cars without a new permit will be towed.',
    qr: 'permit-renewal.example/idris',
    tells: [['qr', 'permit-renewal.example'], ['note', 'Not sent by our own server, and not signed'], ['text', 'Scan the code with your phone'], NEW],
    why: 'Anybody can write our address on an envelope, so check how it got here. And the code opens a strange site, on a phone that nobody here protects.',
    after: 'Idris signed in on a phone. None of our alarms saw it.',
  }, {
    id: 'consent', hard: 1, to: 'dmitri', copies: 17, called: 'consent phishing',
    ...sender('Replywren', 'hello@replywren.example'),
    subject: 'Let your inbox answer itself',
    text: 'Connect your work mailbox. The app can then read, send and delete mail for you.',
    button: 'Allow', link: 'login.heronwick.example/allow/replywren',
    tells: [['text', 'read, send and delete mail for you'], ['text', 'Connect your work mailbox'], ['button', 'Allow'], ['link', '/allow/replywren'], ['address', 'replywren.example'], NEW],
    why: 'The sign-in page is real. The danger is what you allow there: the whole mailbox, and a new password does not take that back.',
    after: 'Dmitri clicked Allow. The app read five years of mail.',
  }, {
    id: 'prove-human', hard: 1, to: 'jonah', copies: 14, called: 'ClickFix',
    ...sender('Security Check', 'check@human-check.example'),
    subject: 'One step left to read your message',
    text: 'Prove that you are human: open the command window, paste the line we copied for you and press Enter.',
    button: 'Show me how', link: 'human-check.example/verify',
    tells: [['text', 'open the command window, paste the line we copied for you and press Enter'], ...at('human-check.example', 'link', 'address'), NEW],
    why: 'No real check asks for that. The line is a command, and with Enter you run it yourself. No mail filter ever gets to see it.',
    after: 'Jonah pasted the line. The computer did the rest.',
  }, {
    id: 'stranger-share', hard: 1, to: 'esther', copies: 37, called: 'legitimate service abuse',
    ...S.files, path: { sent: true, signed: true, reply: 'hr.desk@freemailbox.example', note: 'Sent and signed by cubbyhold.example. Answers go to a free mailbox.' },
    subject: 'HR Desk shared a file: Salary review',
    text: 'hr.desk@freemailbox.example gave you access. Sign in to open it.',
    button: 'Open', link: 'cubbyhold.example/s/7Qe2',
    tells: [['text', 'hr.desk@freemailbox.example'], ['reply', 'freemailbox.example'], ['note', 'Answers go to a free mailbox'], ['subject', 'HR Desk']],
    why: 'The file service is real, and anybody can use it. The person behind this file writes from a free mailbox, and that is not our People team.',
    after: 'Esther opened it. The file asked for a password, too.',
  }, {
    id: 'device-code', hard: 2, to: 'chiamaka', copies: 3, called: 'device code phishing',
    ...S.ida,
    subject: 'Our call tomorrow: how to join',
    text: 'We have a new system. Please open your own sign-in page and type in the code KRTW-PLMN, and you will be on the call.',
    button: 'Sign-in page', link: 'login.heronwick.example/device',
    tells: [['text', 'type in the code KRTW-PLMN'], ['link', '/device']],
    why: 'The page is ours, the code is not. It signs in whoever made it, with your account. Somebody has taken over Ida’s mailbox.',
    after: 'Chiamaka typed the code. Somebody else was signed in.',
  }, {
    id: 'approve-flood', hard: 2, to: 'owen', copies: 1, called: 'MFA fatigue',
    ...S.login,
    subject: 'Approve this sign-in? Request 6 in 4 minutes',
    text: 'A laptop we have never seen wants to sign in as Owen. The password was right.',
    button: 'Approve', link: 'login.heronwick.example/approve',
    tells: [['subject', 'Request 6 in 4 minutes'], ['text', 'A laptop we have never seen'], ['text', 'The password was right'], ['button', 'Approve']],
    why: 'Our own page sent this, but a thief with Owen’s password set it off, and hopes that somebody gets tired. Owen needs a new password now.',
    after: 'Owen tapped Approve to make it stop.',
  }]),

  ...mail(4, true, [{
    id: 'new-sign-in', hard: 0, to: 'noor', ...S.login,
    subject: 'New sign-in from your usual laptop',
    text: 'This morning, at the office. If this was you, there is nothing to do.',
    why: 'It only tells you something. The address is ours, and there is no button and no code.',
    after: 'Noor read it, nodded and went on.',
    cost: 'The help desk spent an hour on a sign-in that was fine.',
  }, {
    id: 'password-soon', hard: 0, to: 'viktor', ...S.it,
    subject: 'Your password expires in 5 days',
    text: 'Change it on your computer as usual. This email has no link on purpose.',
    why: 'Our own address, and no link, because you know the way. Nobody can send you to a wrong page like this.',
    after: 'Viktor changed it the same day.',
    cost: 'Five days later Viktor was locked out.',
  }, {
    id: 'colleague-share', hard: 1, to: 'bogdan', ...S.files,
    path: { sent: true, signed: true, reply: 'walt.pender@heronwick.example', note: 'Sent and signed by cubbyhold.example. Answers go to Walt.' },
    subject: 'Walt Pender shared a file: Dock schedule',
    text: 'walt.pender@heronwick.example gave you access.',
    button: 'Open', link: 'cubbyhold.example/s/2Kd9',
    why: 'The file service we always use, and the person behind the file is Walt, with the right address.',
    after: 'Bogdan moved two trucks to the afternoon.',
    cost: 'Three trucks came at once, to one door.',
  }, {
    id: 'guest-wifi', hard: 1, to: 'paloma', ...S.nadia,
    subject: 'Wi-Fi for Thursday’s visitors',
    text: 'Please print this code for the meeting room. It works until 6 PM that day.',
    qr: 'heronwick.example/guest',
    odd: ['qr', 'heronwick.example/guest'],
    why: 'A QR code is only a link that you cannot read. Lift it, and you see that this one stays on our own domain.',
    after: 'Paloma printed it large. Nobody had to ask.',
    cost: 'Eight visitors asked for the password, one by one.',
  }, {
    id: 'timesheets', hard: 1, to: 'tamsin', ...S.adaeze,
    subject: 'Time sheets close tonight',
    text: 'Please sign in with your usual account and check your hours. Anything still missing tomorrow cannot be paid this month.',
    button: 'Open time sheets', link: 'heronwick.example/people/time',
    odd: ['subject', 'close tonight'],
    why: 'A deadline and a sign-in, and still fine: the place is what counts. This page is on heronwick.example, and Adaeze writes from there too.',
    after: 'Tamsin found two missing hours, and got them.',
    cost: 'Two hours of overtime were never paid.',
  }, {
    id: 'front-desk', hard: 1, to: 'leila', ...sender('Vossarine Hotels', 'frontdesk@vossarine.example'),
    subject: 'Your visit on Thursday: where to sign in',
    text: 'Just come to the front desk and bring a photo ID. There is nothing to fill out online.',
    button: 'How to find us', link: 'vossarine.example/directions',
    odd: ['seen', FIRST],
    why: 'A new address, but both the address and the link are on our customer’s domain. And you sign in at a desk, with a person.',
    after: 'Leila got a visitor badge and a coffee.',
    cost: 'Leila stood in the lobby without an ID.',
  }, {
    id: 'tuesday-together', hard: 2, to: 'theo', ...S.tobias,
    subject: 'New sign-in app next week',
    text: 'I will come by on Tuesday and we will set it up together. If somebody asks you to install it before that, it is not me.',
    odd: ['subject', 'New sign-in app'],
    why: 'Nothing to click and nothing to hand over. Tobias even tells you how to spot somebody who only pretends.',
    after: 'Five minutes on Tuesday, and Theo was set.',
    cost: 'On Wednesday the old app stopped. So did Theo.',
  }, {
    id: 'signature', hard: 2, to: 'marta', ...S.signing,
    path: { sent: true, signed: true, reply: 'orrin.fell@fellstrand.example', note: 'Sent and signed by penrowe.example. Answers go to Fellstrand Law.' },
    subject: 'Please sign: Vossarine contract, final version',
    text: 'Sent on behalf of orrin.fell@fellstrand.example. Fellstrand Law will give you the access code by phone.',
    button: 'Read and sign', link: 'penrowe.example/d/4F81',
    odd: ['reply', 'orrin.fell@fellstrand.example'],
    why: 'A signing service writes for others, that is its job. The service, the link and the lawyer behind it are all in our address book.',
    after: 'Marta got the code by phone, read it all and signed.',
    cost: 'The contract sat unsigned until the offer ran out.',
  }]),
];

/* ---------- 5 from the inside ---------- */
// The baits come from the right addresses: somebody else is sitting in those mailboxes.

const INSIDERS = [
  ...mail(5, false, [{
    id: 'boss-secret', hard: 0, to: 'lena', copies: 1, called: 'business email compromise',
    ...S.marta,
    subject: 'Urgent, and only for you',
    text: 'Pay $18,400 to a new partner today. I cannot talk now. Keep it between us until I am back.',
    tells: [['text', 'Keep it between us'], ['text', 'Pay $18,400 to a new partner today'], ['text', 'I cannot talk now'], ['subject', 'only for you']],
    why: 'The address is right because somebody has taken over Marta’s mailbox. A new partner, a hurry and a secret: each one is a reason to call first.',
    after: 'Lena paid. Marta came back and knew nothing about it.',
  }, {
    id: 'six-digits', hard: 0, to: 'amina', copies: 4, called: 'one-time code theft',
    ...S.tobias,
    subject: 'Fixing your mailbox',
    text: 'You will get a six-digit code in a moment. Send it to me and we are done.',
    tells: [['text', 'Send it to me'], ['text', 'You will get a six-digit code in a moment']],
    why: 'A sign-in code is for you alone, no help desk ever needs it. Somebody has taken over Tobias’s mailbox and is signing in as Amina.',
    after: 'Amina sent the code. It worked, for somebody else.',
  }, {
    id: 'thread-reply', hard: 1, to: 'mateo', copies: 2, called: 'thread hijacking',
    ...S.printStudio,
    subject: 'Re: Re: Catalog, third proof',
    text: 'We found one more mistake on page 4. The corrected pages are in the new folder.',
    button: 'Open the folder', link: 'tamarrow-proofs.example/catalog',
    tells: [['link', 'tamarrow-proofs.example']],
    why: 'A reply in an old thread feels safe. But somebody has taken over the print shop’s mailbox, and the folder is not on tamarrow.example.',
    after: 'Mateo signed in. Soon that mailbox wrote to everybody.',
  }, {
    id: 'second-later', hard: 1, to: 'desmond', copies: 1, called: 'pretexting',
    ...S.lena,
    subject: 'Payment 7768',
    text: 'I am on the train with bad reception. Please approve it on your own this time.',
    tells: [['text', 'Please approve it on your own this time'], ['text', 'on the train with bad reception']],
    why: 'Two people sign so that one stolen mailbox is not enough. Somebody has taken over Lena’s, and asks you to skip exactly that.',
    after: 'Desmond approved it alone. The second name never came.',
  }, {
    id: 'payday', hard: 1, to: 'rosa', copies: 45, called: 'lateral phishing',
    ...S.june,
    subject: 'December pay: confirm your bank details',
    text: 'Larkmoor is moving to a new system tonight. If your details are missing, you will not be paid until January.',
    button: 'Confirm my details', link: 'larkmoor-staff.example/confirm',
    tells: [['link', 'larkmoor-staff.example'], ['subject', 'confirm your bank details']],
    why: 'It is June’s own address, because somebody has taken over the mailbox. The link gives it away: our payroll company is larkmoor.example.',
    after: 'Rosa confirmed. In December the salary did not come.',
  }, {
    id: 'forward-all', hard: 2, to: 'saoirse', copies: 11, called: 'forwarding rule abuse',
    ...S.nadia,
    subject: 'Mailbox move this weekend',
    text: 'So that nothing gets lost, please forward all your mail to backup@heronwick-archive.example until Monday.',
    tells: [['text', 'backup@heronwick-archive.example']],
    why: 'That address is not ours. Somebody has taken over Nadia’s mailbox, and a forwarding rule keeps sending copies out even after a new password.',
    after: 'Saoirse set it up. Every quote now has a second reader.',
  }, {
    id: 'moved-call', hard: 2, to: 'owen', copies: 6, called: 'calendar phishing',
    ...S.priya,
    subject: 'Vossarine call moves to Thursday, 11:30 AM',
    text: 'Ida cannot make it on Wednesday. Please accept the new invitation and delete the old one.',
    file: 'invite.ics', really: 'A calendar entry. Its Join button opens heronwick-meet.example.',
    tells: [['really', 'Its Join button opens heronwick-meet.example']],
    why: 'Somebody has taken over Priya’s mailbox, and that page is not ours. Delete the meeting as well: it can stay in the calendar when the email is gone.',
    after: 'Owen signed in to join, and waited alone.',
  }, {
    id: 'lost-phone', hard: 2, to: 'nadia', copies: 1, called: 'help desk social engineering',
    ...S.desmond,
    subject: 'New phone for my sign-in',
    text: 'I lost mine on the way in. Please take it off my account and add this one: 555-0186. I cannot call you, obviously.',
    tells: [['text', 'add this one: 555-0186'], ['text', 'I cannot call you, obviously'], ['subject', 'New phone for my sign-in']],
    why: 'With another phone on the account, a thief can stay for good. Somebody has taken over Desmond’s mailbox, so check in person, never by email.',
    after: 'Nadia added the phone. Now Desmond is the one locked out.',
  }]),

  ...mail(5, true, [{
    id: 'gloves', hard: 0, to: 'mei', ...S.walt,
    subject: 'dock dor 3 is stuck agian',
    text: 'typing with gloves on. trucks go to door 1 untill tomorrow. pls tell the drivers',
    odd: ['subject', 'dock dor 3 is stuck agian'],
    why: 'Bad spelling proves nothing. The address is Walt’s own, and nobody asks for money, a code or a click.',
    after: 'Mei sent the next truck to door 1.',
    cost: 'The next truck waited at door 3 for an hour.',
  }, {
    id: 'nice-catch', hard: 0, to: 'freya', ...S.it,
    subject: 'You reported our test email',
    text: 'Nice catch. Nothing else to do.',
    why: 'Our own address, good news and no task. Whoever reports something should hear back.',
    after: 'Freya told the whole table.',
    cost: 'Freya never heard that the report was right.',
  }, {
    id: 'call-me', hard: 1, to: 'priya', ...S.marta,
    subject: 'Please call me, it cannot wait',
    text: 'It is about the big Vossarine order. You have my number.',
    odd: ['subject', 'it cannot wait'],
    why: 'Urgent, but it moves the talk to a number you already have. A thief in the mailbox could not pick up that phone.',
    after: 'Priya called, and the order was saved.',
    cost: 'Vossarine waited a day, then asked somebody else.',
  }, {
    id: 'became-friday', hard: 1, to: 'rahul', ...S.parts,
    subject: 'Re: Re: FW: Re: Order 2208',
    text: 'Friday instead of Thursday, sorry. Our truck is in the shop. Price and bank account stay the same.',
    odd: ['subject', 'Re: Re: FW: Re:'],
    why: 'An ugly subject, but the right address. Price and bank account stay the same, and there is nothing to click.',
    after: 'Rahul moved the delivery to Friday.',
    cost: 'Four people waited all Thursday for a truck.',
  }, {
    id: 'wrong-green', hard: 1, to: 'luca', ...sender('Imogen Stroud', 'imogen.stroud@vossarine.example'),
    subject: 'This is NOT what we ordered',
    text: '40 lamps for our harbor hotel, all in the wrong green. I expect a call today.',
    odd: ['subject', 'This is NOT what we ordered'],
    why: 'Angry is not suspicious, and neither is new. The domain is our customer’s, there is nothing to click, and no new number to call.',
    after: 'Luca called back at once, and the hotel stayed.',
    cost: 'Nobody called. The next order went to somebody else.',
  }, {
    id: 'your-laptop', hard: 2, to: 'gus', ...S.tobias,
    subject: 'Please stop using your laptop',
    text: 'It may have a virus. Turn the Wi-Fi off, leave the laptop on and bring it to my desk. I will not ask for your password.',
    odd: ['subject', 'stop using your laptop'],
    why: 'It sounds alarming, but it sends you to a person at a desk, not to a page, a number or a download.',
    after: 'Gus carried it over. Tobias found it in ten minutes.',
    cost: 'The virus had the whole day, and two more laptops.',
  }, {
    id: 'second-signature', hard: 2, to: 'marta', ...S.lena,
    subject: 'Payment 7741 needs you too',
    text: '$9,650 for Tamarrow, due today. I signed first, and it is waiting for you in the payment system, as always.',
    odd: ['text', 'due today'],
    why: 'Money and a deadline, but the usual way: a partner we know, in the system where two people sign.',
    after: 'Marta checked the amount and signed.',
    cost: 'Tamarrow stopped the next print run.',
  }, {
    id: 'home-address', hard: 2, to: 'wen', ...S.june,
    subject: 'Your new home address',
    text: 'Please change it yourself on the people page. Do not send it by email, not even to me.',
    button: 'People page', link: 'heronwick.example/people/me',
    odd: ['text', 'Do not send it by email'],
    why: 'It is about personal data, but on our own page, and June wants to keep it out of email. That is how it should be.',
    after: 'Wen changed it in a minute.',
    cost: 'Wen’s tax papers went to the old apartment.',
  }]),
];

export const MESSAGES = [...LOOKALIKES, ...ATTACHMENTS, ...REQUESTS, ...SIGN_IN, ...INSIDERS];

/* ---------- from a lost window ---------- */
// A colleague's own mailbox in the hands of a thief: right name, right address, every check passes.
// {name}, {first} and {job} are the lost colleague, {to} is the first name of whoever gets it. The game fills them in.

export const INSIDE = [{
  id: 'in-code', copies: 5, called: 'one-time code theft',
  subject: 'Locked out again',
  text: 'I typed in your number by mistake, so my sign-in code went to your phone. Can you send it to me?',
  tells: [['text', 'Can you send it to me?'], ['text', 'my sign-in code went to your phone']],
  why: 'A code on your phone opens your account, nobody else’s. Whoever asks for it from {first}’s mailbox is signing in as you.',
  after: '{to} sent it. The next mailbox was gone in a minute.',
}, {
  id: 'in-photo', copies: 30,
  subject: 'Is this you?',
  text: 'I found an old picture from the summer party. You have to see it.',
  button: 'See the picture', link: 'old-photos.example/party',
  tells: [['link', 'old-photos.example']],
  why: 'The mailbox is {first}’s, the site behind the button is not ours. Curiosity does the rest, so lift the link first.',
  after: '{to} had to sign in first, and never saw a picture.',
}, {
  id: 'in-folder', copies: 12,
  subject: 'Have a look at this, {to}',
  text: 'I need your opinion on two pages. Your work password opens the folder.',
  button: 'Open the folder', link: 'team-folder.example/two-pages',
  tells: [['link', 'team-folder.example'], ['text', 'Your work password opens the folder']],
  why: 'We share files on cubbyhold.example. This folder is somewhere else, and it wants the password for your work account.',
  after: '{to} typed it in. The two pages were empty.',
}, {
  id: 'in-notes', copies: 9, called: 'HTML attachment',
  subject: 'Notes from this morning',
  text: 'They got a bit long, sorry. The last page is about you.',
  file: 'notes.html', really: 'A web page. It opens in the browser and asks for your work password.',
  tells: [['really', 'asks for your work password'], ['file', '.html']],
  why: 'Notes are a document, and this is a web page sent as a file. The sender is right only because {first}’s mailbox was stolen.',
  after: '{to} signed in, to read the last page first.',
}, {
  id: 'in-really-you', copies: 1,
  subject: 'Re: Is this really from you?',
  text: 'Yes, it is me, all good. Please open the file from before, I need it back today.',
  tells: [['text', 'Yes, it is me, all good'], ['text', 'Please open the file from before']],
  why: 'Whoever sits in {first}’s mailbox answers the email too. Ask another way: walk over, or call a number you know.',
  after: '{to} opened the file, and felt quite safe.',
}, {
  id: 'in-new-number', copies: 14,
  subject: 'I have a new number',
  text: 'It is 555-0178. Please use it from now on, also to check whether an email is really from me.',
  tells: [['text', 'also to check whether an email is really from me'], ['subject', 'new number']],
  why: 'The thief in {first}’s mailbox wants to pick up the phone as well. Check a new number on the old one, or in person.',
  after: '{to} called to check. A stranger said: yes, it is me.',
}, {
  id: 'in-phone-list', copies: 2, called: 'data theft',
  subject: 'Can you send me our phone list?',
  text: 'With the private numbers, please. I am at home today, so use my.work.files@freemailbox.example.',
  tells: [['text', 'my.work.files@freemailbox.example'], ['text', 'With the private numbers']],
  why: 'Work data does not go to a free mailbox, whoever asks. Somebody in {first}’s mailbox is collecting numbers for the next trick.',
  after: '{to} sent 45 private numbers. The calls began at once.',
}, {
  id: 'in-update', copies: 25, called: 'fake update',
  subject: 'Did you get this update yet?',
  text: 'Everybody needs it, and it only takes a minute. A warning will come up, just click through it.',
  button: 'Get the update', link: 'quick-update.example/setup',
  tells: [['text', 'A warning will come up, just click through it'], ['link', 'quick-update.example']],
  why: 'Nobody who means well asks you to click through a warning. And our updates do not live on quick\u2060-\u2060update.example.',
  after: '{to} clicked through it. The update was a back door.',
}, {
  id: 'in-device-code', copies: 7, called: 'device code phishing',
  subject: 'The numbers you asked for',
  text: 'I locked them, to be safe. Open our sign-in page, type in the code WQLD-HJRT, and you can read them.',
  button: 'Sign-in page', link: 'login.heronwick.example/device',
  tells: [['text', 'type in the code WQLD-HJRT'], ['link', '/device']],
  why: 'The page is ours, but the code signs in whoever made it. No file opens there, and it is not {first} who is writing.',
  after: '{to} typed it in. Now two people use that account.',
}, {
  id: 'in-pay-this', copies: 6, called: 'business email compromise',
  subject: 'Can you help me out today?',
  text: 'My company card is not working. Can you pay $380 for me? You will get it back on Friday. Please answer here, I cannot talk.',
  tells: [['text', 'Can you pay $380 for me?'], ['text', 'Please answer here, I cannot talk']],
  why: 'The mailbox is {first}’s, the request is not. Whoever wants money and cannot talk does not want you to hear the voice.',
  after: '{to} paid $380. On Friday nothing came back.',
}, {
  id: 'in-ignore-it', copies: 30,
  subject: 'About the strange email in my name',
  text: 'The warning was a mistake, the email is fine. You can open it. And please delete this one.',
  tells: [['text', 'You can open it. And please delete this one'], ['text', 'The warning was a mistake']],
  why: 'The thief has read the warning too and wants it forgotten. When it is really over, you will hear so in person, not from {first}’s mailbox.',
  after: '{to} opened the strange email after all.',
}, {
  id: 'in-invitation', copies: 20, called: 'remote access tool',
  subject: 'Dinner at my place on Saturday',
  text: 'Just a few of us. The invitation opens only on a computer, not on a phone.',
  button: 'Open the invitation', link: 'party-card.example/open',
  tells: [['text', 'opens only on a computer, not on a phone'], ['link', 'party-card.example']],
  why: 'A real invitation opens anywhere. This one wants a computer, because it installs a tool that lets a stranger control it.',
  after: '{to} opened it. Now a stranger moves the mouse.',
}];

/* ---------- for the end cards ---------- */

export const FACTS = {
  // FBI, public service announcement I-091925-PSA, September 19, 2025: https://www.ic3.gov/PSA/2025/PSA250919
  1: 'In September 2025 the FBI warned of copies of its own website for reporting online crime. Such copies often differ from the real address by a few letters, or only in the ending.',
  // Microsoft, July 23, 2026: 94 to 96 percent of payloads each month, malware 4 to 6 percent: https://www.microsoft.com/en-us/security/blog/2026/07/23/email-threat-landscape-q2-2026-trends-and-insights/
  2: 'From April to June 2026, about 95 of 100 dangerous attachments that Microsoft caught led to a fake sign-in page or showed one. Only about five carried a virus.',
  // FBI, Internet Crime Report 2025, $3,046,598,558: https://www.ic3.gov/AnnualReport/Reports/2025_IC3Report.pdf
  3: 'In 2025 the FBI received reports of more than $3 billion lost to business email compromise: messages in the name of the boss or a supplier that ask for money.',
  // Microsoft, September 22, 2026: https://www.microsoft.com/en-us/security/blog/2026/09/22/unmasking-eviltokens-getting-to-the-root-of-device-code-phishing/
  4: 'In 2026 one criminal service was used to get into more than 12,000 mailboxes at over 10,000 organizations. The victims typed a code into a real sign-in page, and gave away no password.',
  // Microsoft, October 9, 2025: https://www.microsoft.com/en-us/security/blog/2025/10/09/investigating-targeted-payroll-pirate-attacks-affecting-us-universities/
  5: 'In 2025 thieves used 11 stolen mailboxes at three universities to write to almost 6,000 more at 25 universities. They were after the salaries.',
  // How one report leads to all copies: https://learn.microsoft.com/en-us/defender-office-365/air-examples
  end: 'Deleting a bait protects one inbox. One report lets the security team find the same message in all the others and take it out.',
};
