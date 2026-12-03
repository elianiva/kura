import { css } from '#styled-system/css'

export const styles = {
  shell: css({ w: 'min(100% - 3rem, 40rem)', mx: 'auto', py: '12' }),
  header: css({ mb: '10' }),
  brand: css({
    fontWeight: 'bold',
    letterSpacing: '-0.02em',
    _hover: { textDecoration: 'underline' },
  }),
  title: css({ mb: '6', fontSize: '2xl', fontWeight: 'bold', letterSpacing: '-0.03em' }),
  heading: css({ mt: '8', mb: '3', fontSize: 'md', fontWeight: 'semibold' }),
  list: css({ display: 'flex', flexDirection: 'column', gap: '2' }),
  tags: css({ display: 'flex', flexWrap: 'wrap', gap: '2' }),
  link: css({
    textDecoration: 'underline',
    textUnderlineOffset: '0.2em',
    _hover: { color: 'inkHover' },
  }),
  bookmark: css({ display: 'flex', flexDirection: 'column', gap: '1', mb: '5' }),
  bookmarkTitle: css({
    fontWeight: 'semibold',
    textDecoration: 'underline',
    textUnderlineOffset: '0.2em',
  }),
  description: css({ color: 'muted', lineHeight: '1.5' }),
  tag: css({
    color: 'muted',
    fontSize: 'sm',
    _hover: { color: 'ink', textDecoration: 'underline' },
  }),
  message: css({ color: 'muted' }),
}
