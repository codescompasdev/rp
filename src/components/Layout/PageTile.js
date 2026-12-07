import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';

/** Pločica stranice: početna (velika, sa oznakom modula i opisom) i meni na telefonu (compact). */
export default function PageTile({ item, group, tag, compact = false, current = false }) {
    const Icon = item.icon;
    return (
        <Link href={item.path} className="pt" data-compact={compact} aria-current={current ? 'page' : undefined}>
            {(!compact || tag) && (
                <span className="pt-top">
                    <span className="pt-tag">{tag || group.title}</span>
                    {!compact && <ArrowUpRight size={16} className="pt-arrow" aria-hidden="true" />}
                </span>
            )}
            <span className="pt-icon" style={{ background: group.bg, color: group.fg }} aria-hidden="true">
                <Icon size={compact ? 19 : 22} strokeWidth={1.8} />
            </span>
            <span className="pt-text">
                <b>{item.name}</b>
                {!compact && item.desc && <small>{item.desc}</small>}
            </span>
        </Link>
    );
}
