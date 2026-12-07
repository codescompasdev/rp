import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';

/** Pločica stranice na početnoj (oznaka modula, ikona, naziv i opis). */
export default function PageTile({ item, group, tag, current = false }) {
    const Icon = item.icon;
    return (
        <Link href={item.path} className="pt" aria-current={current ? 'page' : undefined}>
            <span className="pt-top">
                <span className="pt-tag">{tag || group.title}</span>
                <ArrowUpRight size={16} className="pt-arrow" aria-hidden="true" />
            </span>
            <span className="pt-icon" style={{ background: group.bg, color: group.fg }} aria-hidden="true">
                <Icon size={22} strokeWidth={1.8} />
            </span>
            <span className="pt-text">
                <b>{item.name}</b>
                {item.desc && <small>{item.desc}</small>}
            </span>
        </Link>
    );
}
