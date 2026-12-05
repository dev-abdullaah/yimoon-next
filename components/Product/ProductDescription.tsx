// components/Product/ProductDescription.tsx
import React from 'react';

export interface ProductDescriptionProps {
    description?: string | null;
    emptyText?: string;
}

type Block =
    | { type: 'h'; level: 2 | 3; text: string }
    | { type: 'ul'; items: string[] }
    | { type: 'ol'; items: string[] }
    | { type: 'p'; text: string };

const HEADING_RE = /^\s*(#{2,3})\s+(.+)$/;
const BULLET_RE = /^\s*(?:[-*•▪▸►✓✔]|\u2022)\s+(.+)$/;
const ORDERED_RE = /^\s*\d+[.)]\s+(.+)$/;

function renderInlineFormatting(text: string): React.ReactNode {
    const parts = text.split(/(\*\*[^*]+\*\*)/g);
    return parts.map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
            return (
                <strong key={i} style={{ fontWeight: 600, color: '#0f172a' }}>
                    {part.slice(2, -2)}
                </strong>
            );
        }
        return part;
    });
}

/**
 * Renders a product description while preserving line breaks, headings (`##`/`###`),
 * bold spans (`**...**`), and bulleted/numbered lines as proper HTML lists.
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

        const headingMatch = line.match(HEADING_RE);
        if (headingMatch) {
            const level = headingMatch[1].length === 2 ? 2 : 3;
            blocks.push({ type: 'h', level, text: headingMatch[2].trim() });
            continue;
        }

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
                if (block.type === 'h') {
                    return (
                        <h3
                            key={idx}
                            style={{
                                margin: idx === 0 ? '0 0 2px' : '6px 0 2px',
                                fontSize: block.level === 2 ? '16px' : '14.5px',
                                fontWeight: 700,
                                color: '#0f172a',
                            }}
                        >
                            {renderInlineFormatting(block.text)}
                        </h3>
                    );
                }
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
                                <li key={i}>{renderInlineFormatting(item)}</li>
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
                                <li key={i}>{renderInlineFormatting(item)}</li>
                            ))}
                        </ol>
                    );
                }
                return (
                    <p key={idx} style={{ margin: 0 }}>
                        {renderInlineFormatting(block.text)}
                    </p>
                );
            })}
        </div>
    );
}
