/**
 * One colour a post status, wherever a status is drawn: the Status pies of
 * both dashboards and the borders of the preview's thumbnails. Pending,
 * flagged and deleted are Danbooru's own (blue, red, grey); banned and
 * appealed are picked to stay apart from those for a colour-blind viewer.
 */
export const STATUS_COLORS: Record<string, string> = {
  active: '#2da44e',
  deleted: '#6e7781',
  pending: '#0969da',
  flagged: '#cf222e',
  banned: '#d4a72c',
  appealed: '#e052b8',
};
