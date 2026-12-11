# Third-party notices

The application ships with a font, a set of icons and a few code libraries made by other people. Their licences ask that the
copyright notice and the licence text travel with every copy, so this file is part of the repository and is also published
next to the application as `THIRD_PARTY_NOTICES.txt`.

This list covers what is inside the built application. The tools used to build and test it (Vite, Vitest, fake-indexeddb,
write-excel-file for test files) are not shipped. `tests/notices.test.js` checks that the names and versions below match
the installed packages.

## Font

| Name | Version | Licence | Copyright |
|---|---|---|---|
| Tajawal (npm package `@fontsource/tajawal`) | 5.3.1 (font version 1.700) | SIL Open Font License 1.1 | (c) 2017 by Boutros International, as recorded in the font files. Published through Google Fonts. |

Tajawal is used unmodified (the application only declares font metric overrides in CSS; the font files are not edited).
It is bundled with the application and is not sold on its own. The full licence text is under "SIL Open Font License 1.1" below.

## Icons

| Name | Version | Licence | Copyright |
|---|---|---|---|
| Lucide (npm package `lucide`) | 1.89.0 | ISC | Copyright (c) 2026 Lucide Icons and Contributors |

Some Lucide icons derive from the Feather project (MIT, Copyright (c) 2013-present Cole Bemis). Which of the icons used here
are of that kind has not been checked one by one, so both notices are included in full below. Two icons are drawn for this
project and are not from Lucide: the standing log and the logo mark (`src/ui/icons.js`).

## Code libraries inside the application

| Package | Version | Licence | Notice |
|---|---|---|---|
| `crypto-js` | 4.2.0 | MIT | Copyright (c) 2009-2013 Jeff Mott; (c) 2013-2016 Evan Vosberg |
| `fflate` | 0.8.3 | MIT | Copyright (c) 2026 Arjun Barrett |
| `jsbarcode` | 3.12.3 | MIT | Author Johan Lindell (the package ships no licence file; its package.json declares MIT) |
| `qrcode-generator` | 2.0.4 | MIT | Author Kazuhiko Arase (the package ships no licence file; its package.json declares MIT) |
| `read-excel-file` | 9.3.20 | MIT | Copyright (c) 2018 gitlab.com/catamphetamine |
| `worker-f` | 0.1.25 | MIT | Copyright (c) 2018 gitlab.com/catamphetamine |

`fflate` and `worker-f` are pulled in by `read-excel-file`. The MIT text that applies to all six is under "MIT licence" below.

---

## SIL Open Font License 1.1

Applies to: Tajawal.

-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.

---

## ISC licence

Applies to: Lucide.

ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

## MIT licence

Applies to: the icons derived from Feather (Copyright (c) 2013-present Cole Bemis), and to the six code libraries listed
above, each under the copyright notice given for it in the table.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
