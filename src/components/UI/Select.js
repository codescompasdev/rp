'use client';

import { Children, Fragment, isValidElement, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

const fold = (text) => String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

function textOf(node) {
    if (node == null || typeof node === 'boolean') return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(textOf).join('');
    if (isValidElement(node)) return textOf(node.props.children);
    return '';
}

function collectOptions(children, out = []) {
    Children.forEach(children, (child) => {
        if (!isValidElement(child)) return;
        if (child.type === Fragment || child.type === 'optgroup') {
            collectOptions(child.props.children, out);
            return;
        }
        if (child.type === 'option') {
            const label = textOf(child.props.children);
            out.push({ value: String(child.props.value ?? label), label, disabled: Boolean(child.props.disabled) });
        }
    });
    return out;
}

/**
 * Padajući meni u stilu aplikacije umjesto sistemskog <select>.
 * Isti API kao <select>: value, onChange(e) sa e.target.value, djeca su <option>.
 */
export default function Select({
    value, onChange, children, className = '', style, disabled, name, id, required, icon: Icon, title,
    'aria-label': ariaLabel, 'aria-labelledby': ariaLabelledby,
}) {
    const options = collectOptions(children);
    const current = String(value ?? '');
    // kao sistemski select: bez poklapanja prikazuje prvu opciju koja nije onemogućena
    const selected = options.find((option) => option.value === current) || options.find((option) => !option.disabled);
    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(-1);
    const [pos, setPos] = useState(null);
    const btnRef = useRef(null);
    const listRef = useRef(null);
    const typed = useRef({ text: '', at: 0 });
    const listId = useId();

    const place = () => {
        const rect = btnRef.current?.getBoundingClientRect();
        if (!rect) return;
        const below = window.innerHeight - rect.bottom;
        const wanted = Math.min(300, options.length * 38 + 14);
        const up = below < wanted && rect.top > below;
        setPos({
            left: rect.left,
            minWidth: rect.width,
            maxWidth: window.innerWidth - rect.left - 8,
            maxHeight: Math.max(150, Math.min(300, (up ? rect.top : below) - 14)),
            ...(up ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }),
        });
    };

    const openList = () => {
        if (disabled) return;
        place();
        setActive(Math.max(0, options.indexOf(selected)));
        setOpen(true);
    };

    const close = (focus = true) => {
        setOpen(false);
        if (focus) btnRef.current?.focus();
    };

    const choose = (option) => {
        if (!option || option.disabled) return;
        close();
        if (option.value === current) return; // ista vrijednost: bez onChange, kao <select>
        const target = { value: option.value, name };
        onChange?.({ target, currentTarget: target, preventDefault() {}, stopPropagation() {} });
    };

    const step = (from, dir) => {
        let i = from;
        for (let n = 0; n < options.length; n += 1) {
            i = (i + dir + options.length) % options.length;
            if (!options[i].disabled) return i;
        }
        return from;
    };

    const onKeyDown = (event) => {
        if (disabled) return;
        const { key } = event;
        if (!open) {
            if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) {
                event.preventDefault();
                openList();
            }
            return;
        }
        if (key === 'Escape') {
            // ne zatvara i prozor (modal) u kojem je meni
            event.preventDefault();
            event.stopPropagation();
            close();
        } else if (key === 'Tab') {
            close(false);
        } else if (key === 'ArrowDown' || key === 'ArrowUp') {
            event.preventDefault();
            setActive((i) => step(i, key === 'ArrowDown' ? 1 : -1));
        } else if (key === 'Home' || key === 'End') {
            event.preventDefault();
            setActive(key === 'Home' ? step(-1, 1) : step(options.length, -1));
        } else if (key === 'Enter' || key === ' ') {
            event.preventDefault();
            choose(options[active]);
        } else if (key.length === 1) {
            const now = Date.now();
            typed.current = { text: now - typed.current.at > 700 ? key : typed.current.text + key, at: now };
            const i = options.findIndex((option) => !option.disabled && fold(option.label).startsWith(fold(typed.current.text)));
            if (i >= 0) setActive(i);
        }
    };

    useEffect(() => {
        if (!open) return undefined;
        const outside = (event) => {
            if (!listRef.current?.contains(event.target) && !btnRef.current?.contains(event.target)) close(false);
        };
        window.addEventListener('pointerdown', outside);
        window.addEventListener('scroll', outside, true);
        window.addEventListener('resize', outside);
        return () => {
            window.removeEventListener('pointerdown', outside);
            window.removeEventListener('scroll', outside, true);
            window.removeEventListener('resize', outside);
        };
    }, [open]);

    useEffect(() => {
        if (open && active >= 0) listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' });
    }, [open, active]);

    return (
        <>
            <button
                ref={btnRef}
                type="button"
                id={id}
                className={`ui-select ${className}`}
                style={style}
                title={title}
                disabled={disabled}
                aria-label={ariaLabel}
                aria-labelledby={ariaLabelledby}
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-controls={open ? listId : undefined}
                aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
                onClick={() => (open ? close() : openList())}
                onKeyDown={onKeyDown}
            >
                {Icon && <Icon size={15} className="ui-select-icon" aria-hidden="true" />}
                <span className="ui-select-value" data-empty={!selected || selected.value === ''}>{selected?.label ?? ''}</span>
                <ChevronDown size={15} className="ui-select-chevron" aria-hidden="true" />
            </button>
            {/* skriveno polje: obavezan izbor i dalje zaustavlja slanje forme, a name ide u formu */}
            {(required || name) && (
                <input className="ui-select-proxy" tabIndex={-1} aria-hidden="true" name={name} value={selected?.value ?? ''} required={required} onChange={() => {}} />
            )}
            {open && pos && createPortal(
                <ul ref={listRef} id={listId} role="listbox" aria-label={ariaLabel} className="ui-select-list" style={{ position: 'fixed', ...pos }}>
                    {options.map((option, i) => (
                        <li
                            key={`${option.value}-${i}`}
                            id={`${listId}-${i}`}
                            role="option"
                            aria-selected={option === selected}
                            aria-disabled={option.disabled || undefined}
                            data-active={i === active}
                            onMouseEnter={() => setActive(i)}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => choose(option)}
                        >
                            <span>{option.label || ' '}</span>
                            {option === selected && <Check size={15} aria-hidden="true" />}
                        </li>
                    ))}
                </ul>,
                document.body,
            )}
        </>
    );
}
