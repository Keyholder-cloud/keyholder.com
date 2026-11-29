import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useStore } from '../data/store';
import { Icon } from './Icon';

// Back goes to the page you came from (Home, Tenants, Rentals…), not to a fixed parent page. The app's shell
// records each page you visit; a page opened straight from a link falls back to its parent.

const stack: string[] = [];
/** Called by the shell on every page change. Going back to the page before pops it, so Back never loops. */
export function trackPath(path: string) {
  if (stack[stack.length - 1] === path) return;
  if (stack[stack.length - 2] === path) { stack.pop(); return; }
  stack.push(path);
  if (stack.length > 60) stack.shift();
}

const NAMES: [RegExp, string][] = [
  [/^\/today/, 'Home'], [/^\/tenants/, 'Tenants'], [/^\/rentals/, 'Rentals'], [/^\/income/, 'Income'], [/^\/expenses/, 'Expenses'],
  [/^\/paperwork\/taxes/, 'Taxes'], [/^\/paperwork/, 'Paperwork'], [/^\/portfolio/, 'Portfolio'], [/^\/more/, 'More'], [/^\/settings/, 'Settings'], [/^\/find/, 'Find a tenant'],
];

export function BackCrumb({ fallback, label }: { fallback: string; label: string }) {
  const nav = useNavigate();
  const { state } = useStore();
  // The shell records this page just after it shows: until then, the last page recorded is the one before.
  const loc = useLocation();
  const here = loc.pathname + loc.search;
  const top = stack[stack.length - 1];
  const prev = top === here ? stack[stack.length - 2] : top;
  const name = (p: string) => {
    const pr = /^\/rent\/property\/([^/?]+)/.exec(p); if (pr) return state.properties.find((x) => x.id === pr[1])?.nickname ?? 'the property';
    const tn = /^\/rent\/tenant\/([^/?]+)/.exec(p); if (tn) return state.tenants.find((x) => x.id === tn[1])?.names[0] ?? 'the tenant';
    return NAMES.find(([re]) => re.test(p))?.[1];
  };
  const prevName = prev && prev !== here ? name(prev) : undefined;
  if (prevName) return <button type="button" className="crumb linkish" id="back-crumb" onClick={() => nav(-1)}><Icon name="back" size={16} />Back to {prevName}</button>;
  return <Link to={fallback} className="crumb" id="back-crumb"><Icon name="back" size={16} />Back to {label}</Link>;
}
