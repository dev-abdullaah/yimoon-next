// components/Product/ProductDescription.tsx
import React from 'react';

export interface ProductDescriptionProps {
    description?: string | null;
    emptyText?: string;
}

type Block =
    | { type: 'ul'; items: string[] }
    | { type: 'ol'; items: string[] }
    | { type: 'p'; text: string };

const BULLET_RE = /^\s*(?:[-*•▪▸►✓✔]|\u2022)\s+(.+)$/;
const ORDERED_RE = /^\s*\d+[.)]\s+(.+)$/;

/**
 * Renders a plain-text product description while preserving line breaks
 * and formatting bulleted or numbered lines as proper HTML lists.
 */
export default function ProductDescription({
    description,
    emptyText = 'No description available for this product.',
}: ProductDescriptionProps) {
    const raw = (description ?? '').trim();
    if (!raw) {
        return <p style={{ margin: 0 }}>{emptyText}</p>;
    }

    const lines = raw.split(/\r?\n/);
    const blocks: Block[] = [];

    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        const bulletMatch = line.match(BULLET_RE);
        if (bulletMatch) {
            const last = blocks[blocks.length - 1];
            if (last && last.type === 'ul') {
                last.items.push(bulletMatch[1].trim());
            } else {
                blocks.push({ type: 'ul', items: [bulletMatch[1].trim()] });
            }
            continue;
        }

        const orderedMatch = line.match(ORDERED_RE);
        if (orderedMatch) {
            const last = blocks[blocks.length - 1];
            if (last && last.type === 'ol') {
                last.items.push(orderedMatch[1].trim());
            } else {
                blocks.push({ type: 'ol', items: [orderedMatch[1].trim()] });
            }
            continue;
        }

        blocks.push({ type: 'p', text: trimmed });
    }

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', lineHeight: 1.65 }}>
            {blocks.map((block, idx) => {
                if (block.type === 'ul') {
                    return (
                        <ul
                            key={idx}
                            style={{
                                listStyleType: 'disc',
                                paddingLeft: '1.25rem',
                                margin: '2px 0',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '4px',
                            }}
                        >
                            {block.items.map((item, i) => (
                                <li key={i}>{item}</li>
                            ))}
                        </ul>
                    );
                }
                if (block.type === 'ol') {
                    return (
                        <ol
                            key={idx}
                            style={{
                                listStyleType: 'decimal',
                                paddingLeft: '1.25rem',
                                margin: '2px 0',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '4px',
                            }}
                        >
                            {block.items.map((item, i) => (
                                <li key={i}>{item}</li>
                            ))}
                        </ol>
                    );
                }
                return (
                    <p key={idx} style={{ margin: 0 }}>
                        {block.text}
                    </p>
                );
            })}
        </div>
    );
}
