import { registerSidePanel } from '@luxalgo/vela';
import { iconMarkup } from '@luxalgo/vela/ui';

interface EmptyPanel {
  id: string;
  title: string;
  icon: string;
  order: number;
  description: string;
}

const EMPTY_PANELS: EmptyPanel[] = [
  {
    id: 'alerts',
    title: '提醒',
    icon: 'clock',
    order: 20,
    description: '提醒面板占位，P1 接入价格/指标提醒。',
  },
  {
    id: 'screener',
    title: '筛选器',
    icon: 'vk-screener',
    order: 30,
    description: '筛选器占位，P1 接入多品种筛选。',
  },
  {
    id: 'optionsScreener',
    title: '期权筛选器',
    icon: 'vk-options',
    order: 40,
    description: '期权筛选器占位，当前 Mock 阶段不提供期权数据。',
  },
  {
    id: 'econCalendar',
    title: '经济日历',
    icon: 'calendar',
    order: 50,
    description: '经济日历占位，P1 接入财经事件。',
  },
  {
    id: 'pineEditor',
    title: 'Pine 编辑器',
    icon: 'vk-pine',
    order: 60,
    description: 'Pine 编辑器占位，当前只使用 Vela 内置指标。',
  },
  {
    id: 'explore',
    title: '探索',
    icon: 'vk-explore',
    order: 70,
    description: '探索面板占位，P1 接入品种发现。',
  },
];

export function registerPlaceholderPanels(): void {
  for (const panel of EMPTY_PANELS) {
    registerSidePanel({
      id: panel.id,
      title: panel.title,
      icon: panel.icon,
      order: panel.order,
      width: 360,
      minWidth: 280,
      maxWidth: 720,
      resizable: true,
      placement: 'chart',
      mount(_ctx, body) {
        body.innerHTML = `<div class="vk-empty"><div class="vk-empty-icon">${iconMarkup(panel.icon) ?? ''}</div><div class="vk-empty-title">${panel.title}</div><div class="vk-empty-desc">${panel.description}</div></div>`;
        return {};
      },
    });
  }
}
