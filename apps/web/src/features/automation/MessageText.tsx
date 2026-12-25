import {ChevronDown} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {fillMessage, type Example} from './example';
import type {PlanCheck} from './forecast';
import type {Action} from './ruleModel';

/** The words of one message, as the service would write them for the example invoice. */
export function MessageText({action, messages, example}: {action: Action; messages: PlanCheck['messages'] | undefined; example: Example}) {
  const message = messages?.find(m => m.action === action);
  if (!message) return null;
  return <details className="message-text">
    <summary>Read the message<Icon as={ChevronDown} size={16}/></summary>
    <div><strong>{fillMessage(message.subject, example)}</strong>
      <p>{fillMessage(message.text, example)}</p>
      <small>Example for {example.number}, {example.client}</small></div>
  </details>;
}
