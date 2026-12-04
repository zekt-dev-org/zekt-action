// Zekt's error bodies reach logs and error messages as plain text (src/api-client.ts). CodeQL flagged the single-pass
// tag strip (js/incomplete-multi-character-sanitization): `<scr<script>ipt>` left `<script>` behind. No `<` or `>`
// survives now.

import { toPlainText } from '../src/utils';

describe('toPlainText', () => {
  it('drops tags and collapses whitespace', () => {
    expect(toPlainText('<html>\n<body><h1>Not   Found</h1></body></html>')).toBe('Not Found');
  });

  it.each(['<scr<script>ipt>alert(1)</script>', '<<script>script>x', '<img src=x onerror=alert(1)', 'a > b < c'])(
    'leaves no angle bracket in %s',
    (body) => {
      expect(toPlainText(body)).not.toMatch(/[<>]/);
    }
  );

  it('keeps ordinary text as it is', () => {
    expect(toPlainText('Repository not enabled in Zekt')).toBe('Repository not enabled in Zekt');
  });
});
