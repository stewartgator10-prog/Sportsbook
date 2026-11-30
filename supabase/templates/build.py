# Builds the Supabase Auth email templates from one shared, email-safe layout.
# python3 build.py  → *.html (paste each into Supabase → Authentication → Emails → Templates)
import os, json
here = os.path.dirname(os.path.abspath(__file__))
SITE = 'https://bad-beat-club.netlify.app'
HEADER = f'{SITE}/email/header.jpg'
INK, PAPER, PAPER_INK, GRAPE, GRAPE2, GO, GO_INK, GOLD, MUTED = '#0e0720', '#fff8ea', '#2a1e3f', '#20123a', '#2c1a4f', '#3ddc84', '#0b3b22', '#ffc21a', '#6b5a8e'
HEAD = "'Arial Rounded MT Bold','Helvetica Rounded',Arial,Helvetica,sans-serif"
BODY = "Arial,Helvetica,sans-serif"

def button(label, url='{{ .ConfirmationURL }}'):
    return f'''<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:26px auto 8px;">
  <tr><td align="center" bgcolor="{GO}" style="border:3px solid {INK};border-radius:999px;box-shadow:0 5px 0 {INK};">
    <a href="{url}" target="_blank" style="display:inline-block;padding:16px 34px;font-family:{HEAD};font-size:19px;font-weight:bold;color:{GO_INK};text-decoration:none;border-radius:999px;">{label}</a>
  </td></tr>
</table>'''

def fallback(url='{{ .ConfirmationURL }}'):
    return f'''<p style="margin:18px 0 0;font-family:{BODY};font-size:13px;line-height:1.5;color:{MUTED};">Button not working? Copy this link into your browser:<br>
<a href="{url}" style="color:{PAPER_INK};word-break:break-all;">{url}</a></p>'''

def layout(preheader, title, body):
    return f'''<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light">
<title>{title}</title>
<style>
  @media (max-width: 620px) {{ .card {{ width: 100% !important; }} .pad {{ padding: 26px 20px !important; }} h1 {{ font-size: 26px !important; }} }}
  a {{ color: {PAPER_INK}; }}
</style>
</head>
<body style="margin:0;padding:0;background:{GRAPE};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:{GRAPE};">{preheader}&#8203;&#8199;&#65279;&#8203;&#8199;&#65279;&#8203;&#8199;&#65279;&#8203;&#8199;&#65279;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{GRAPE}" style="background:{GRAPE};">
  <tr><td align="center" style="padding:24px 12px;">
    <table role="presentation" class="card" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;border-collapse:separate;">
      <tr><td style="border:4px solid {INK};border-bottom:0;border-radius:22px 22px 0 0;overflow:hidden;background:{GRAPE2};line-height:0;">
        <a href="{SITE}" target="_blank"><img src="{HEADER}" width="592" alt="Bad Beat Club: the party sportsbook, no real money" style="display:block;width:100%;max-width:592px;height:auto;border:0;border-radius:18px 18px 0 0;"></a>
      </td></tr>
      <tr><td class="pad" bgcolor="{PAPER}" style="background:{PAPER};border:4px solid {INK};border-top:0;border-radius:0 0 22px 22px;padding:34px 40px 34px;">
        <h1 style="margin:0 0 14px;font-family:{HEAD};font-size:30px;line-height:1.15;color:{PAPER_INK};">{title}</h1>
        {body}
      </td></tr>
      <tr><td align="center" style="padding:20px 12px 6px;font-family:{BODY};font-size:12px;line-height:1.6;color:#b9a9dc;">
        Bad Beat Club is a party game played with play money: no deposits, no cash-outs, no prizes.<br>
        <a href="{SITE}" style="color:{GOLD};text-decoration:none;font-weight:bold;">bad-beat-club.netlify.app</a> &nbsp;·&nbsp; Built by <a href="https://techboxsolution.com/" style="color:#b9a9dc;">TechBox Solutions</a>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>
'''

def p(text, size=17, color=PAPER_INK, top=0):
    return f'<p style="margin:{top}px 0 12px;font-family:{BODY};font-size:{size}px;line-height:1.55;color:{color};">{text}</p>'

T = {
  'confirm-signup': dict(
    subject='Confirm your email: your seat at Bad Beat Club is waiting 🏈',
    pre='One tap and you’re at the table.',
    title='You’re one tap from the table',
    body=p('Thanks for joining Bad Beat Club! Confirm <b>{{ .Email }}</b> and your account is ready.') +
         button('Confirm my email') +
         p('With an account, every game you play is saved, so you can jump back in from any phone or computer and see your stats, your wins and your worst beats.', 15, MUTED, 14) +
         fallback()),
  'reset-password': dict(
    subject='Reset your Bad Beat Club password',
    pre='Choose a new password and get back in the game.',
    title='Lost your password?',
    body=p('Happens to the best of us. Tap below to choose a new password for <b>{{ .Email }}</b>.') +
         button('Choose a new password') +
         p('Didn’t ask for this? Ignore this email and your password stays the same. The link works once and expires soon.', 15, MUTED, 14) +
         fallback()),
  'magic-link': dict(
    subject='Your Bad Beat Club log-in link',
    pre='Tap to log in. No password needed.',
    title='Here’s your way back in',
    body=p('Tap below to log in to Bad Beat Club as <b>{{ .Email }}</b>. Your games will be right where you left them.') +
         button('Log me in') +
         p('Didn’t ask for this? You can ignore this email. The link works once and expires soon.', 15, MUTED, 14) +
         fallback()),
  'change-email': dict(
    subject='Confirm your new email for Bad Beat Club',
    pre='Confirm the switch to your new address.',
    title='Confirm your new email',
    body=p('You asked to change your Bad Beat Club email from <b>{{ .Email }}</b> to <b>{{ .NewEmail }}</b>. Tap below to confirm it.') +
         button('Confirm new email') +
         p('Didn’t ask for this? Ignore this email and nothing changes.', 15, MUTED, 14) +
         fallback()),
  'invite': dict(
    subject='You’re invited to Bad Beat Club 🏈',
    pre='Grab a seat. Watch the game. Find out who knows ball.',
    title='You’ve got an invite',
    body=p('Someone saved you a seat at Bad Beat Club: the party game for watching sports with friends. Real games, play money, and a pocketful of items to throw at each other.') +
         button('Accept the invite') +
         p('It’s free and it’s play money only. Biggest bankroll at the final whistle takes the crown.', 15, MUTED, 14) +
         fallback()),
  'reauthentication': dict(
    subject='Your Bad Beat Club verification code',
    pre='Enter this code to confirm it’s you.',
    title='Confirm it’s you',
    body=p('Enter this code in Bad Beat Club to finish what you started:') +
         f'''<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:20px auto 10px;"><tr>
  <td align="center" bgcolor="{GOLD}" style="border:3px solid {INK};border-radius:16px;padding:14px 30px;font-family:{HEAD};font-size:36px;letter-spacing:8px;color:{INK};">{{{{ .Token }}}}</td></tr></table>''' +
         p('Didn’t ask for this? Someone may be trying to change your account. You can ignore this email.', 15, MUTED, 14)),
}

subjects = {}
for name, t in T.items():
    open(os.path.join(here, f'{name}.html'), 'w').write(layout(t['pre'], t['title'], t['body']))
    subjects[name] = t['subject']
json.dump(subjects, open(os.path.join(here, 'subjects.json'), 'w'), indent=2, ensure_ascii=False)
print('\n'.join(f'{k}: {v}' for k, v in subjects.items()))
