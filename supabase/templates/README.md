# Auth email templates

Branded versions of Supabase's auth emails. They load the header image from
`https://bad-beat-club.netlify.app/email/header.jpg` (`public/email/header.jpg`).

To install: Supabase → Playground project → Authentication → Emails → Templates. For each
template, paste the subject and the whole HTML file into the message body, then Save.

| Supabase template | File | Subject |
|---|---|---|
| Confirm signup | `confirm-signup.html` | Confirm your email: your seat at Bad Beat Club is waiting 🏈 |
| Reset password | `reset-password.html` | Reset your Bad Beat Club password |
| Magic link | `magic-link.html` | Your Bad Beat Club log-in link |
| Change email address | `change-email.html` | Confirm your new email for Bad Beat Club |
| Invite user | `invite.html` | You’re invited to Bad Beat Club 🏈 |
| Reauthentication | `reauthentication.html` | Your Bad Beat Club verification code |

To change the wording, edit `build.py` and run `python3 build.py`.
