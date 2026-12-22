import { Component } from 'preact';
import { openCard } from '../../shell/boardRoute';
import type { Pane } from '../../shell/panes';
import { PRIORITIES, type Card, type Label, type Priority } from '../model/types';
import { Picture } from './Pictures';
import { colorOf, Icon, Name } from './parts';

const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const MAX_DASHES = 8;

const Bars = ({ priority }: { priority: Priority }) => (
  <span
    class="kb-bars"
    data-level={PRIORITIES.indexOf(priority) + 1}
    role="img"
    aria-label={`${priority} priority`}
    title={`${priority} priority`}
  >
    <i />
    <i />
    <i />
  </span>
);

/** Small dashes, one per item (or a share of them on a long list), and the count. */
export function Progress({ card }: { card: Card }) {
  const total = card.checklist.length;
  const done = card.checklist.filter((i) => i.done).length;
  const dashes = Math.min(total, MAX_DASHES);
  const filled = Math.floor((done / total) * dashes);
  return (
    <span class="kb-progress" data-all={done === total ? '' : undefined}>
      <span aria-hidden="true">
        {Array.from({ length: dashes }, (_, i) => (
          <i key={i} data-done={i < filled ? '' : undefined} />
        ))}
      </span>
      {done}/{total}
      <span class="sr-only"> done</span>
    </span>
  );
}

interface TileProps {
  card: Card;
  type: Label | undefined;
  category: Label | undefined;
  comments: number;
  /** Where it opens. A tile never moves to another pane. */
  pane: Pane;
}

/** One card on the board. Renders again only when something it shows has changed. */
export class Tile extends Component<TileProps> {
  override shouldComponentUpdate(next: TileProps) {
    const now = this.props;
    return (
      next.card !== now.card ||
      next.type !== now.type ||
      next.category !== now.category ||
      next.comments !== now.comments
    );
  }

  override render() {
    const { card, type, category, comments, pane } = this.props;
    return (
      <li class="kb-tile" data-card={card.uid}>
        <div class="kb-tile-top">
          {type && (
            <span class="kb-chip" style={colorOf(type.color)}>
              {type.name}
            </span>
          )}
          <Bars priority={card.priority} />
          {category && (
            <span class="kb-category" style={colorOf(category.color)}>
              <span>{category.name}</span>
            </span>
          )}
          <time>{day.format(card.createdAt)}</time>
        </div>
        {/* Its ::after covers the tile, so the whole card opens it. */}
        <button type="button" class="kb-tile-title" onClick={() => openCard(pane, card.uid)}>
          {card.title}
        </button>
        {card.body && <p class="kb-tile-body">{card.body}</p>}
        {card.images[0] && (
          <span class="kb-tile-picture">
            <Picture key={card.images[0].id} image={card.images[0]} size="thumb" alt="" />
            {card.images.length > 1 && (
              <b>
                +{card.images.length - 1}
                <span class="sr-only"> more pictures</span>
              </b>
            )}
          </span>
        )}
        <div class="kb-tile-foot">
          {comments > 0 && (
            <span class="kb-count">
              <Icon name="comment" />
              {comments === 1 ? '1 comment' : `${comments} comments`}
            </span>
          )}
          <Name author={card.raisedBy} />
          {card.checklist.length > 0 && <Progress card={card} />}
        </div>
      </li>
    );
  }
}
