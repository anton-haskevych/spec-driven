export function table(text: string, heading: string) {
  const rows: string[][] = [];
  let cells: string[] = [];
  let section = "";
  Bun.markdown.render(text, {
    heading: (name) => section = name,
    link: (label, { href }) => "[" + label + "](" + href + ")",
    td: (cell) => { cells.push(cell.trim()); return cell; },
    tr: (row) => {
      if (section === heading && cells.length) rows.push(cells);
      cells = [];
      return row;
    },
  });
  return rows;
}
