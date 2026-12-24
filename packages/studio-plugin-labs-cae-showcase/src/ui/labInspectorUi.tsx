import { Children, cloneElement, isValidElement, type ComponentProps, type ReactNode } from 'react';
import { Badge as BaseBadge } from '@barocss/studio-ui/badge';
import {
  DockTab as BaseDockTab,
  DockTabs,
  InspectorSection as BaseInspectorSection,
  MetricCard as BaseMetricCard,
  MetricGrid,
  type DockTabProps,
  type InspectorSectionProps,
  type MetricCardProps,
} from '@barocss/studio-ui/inspector';
import { NativeSelect as BaseNativeSelect } from '@barocss/studio-ui/native-select';
import { translateLabText, useLabLocale } from './labI18n';

export type BadgeProps = ComponentProps<typeof BaseBadge>;
export type NativeSelectProps = ComponentProps<typeof BaseNativeSelect>;

function translateNode(node: ReactNode, locale: 'en' | 'ko'): ReactNode {
  if (locale !== 'ko') return node;
  if (typeof node === 'string') return translateLabText(node, locale);
  if (Array.isArray(node)) return node.map((child) => translateNode(child, locale));
  if (isValidElement<{ children?: ReactNode }>(node)) {
    const child = node.props.children;
    if (typeof child === 'string') {
      return cloneElement(node, undefined, translateLabText(child, locale));
    }
  }
  return node;
}

export function DockTab({ children, ...props }: DockTabProps) {
  const locale = useLabLocale();
  return <BaseDockTab {...props}>{translateNode(children, locale)}</BaseDockTab>;
}

export function InspectorSection({ title, ...props }: InspectorSectionProps) {
  const locale = useLabLocale();
  const localizedTitle = typeof title === 'string' ? translateLabText(title, locale) : title;
  return <BaseInspectorSection {...props} title={localizedTitle} />;
}

export function MetricCard({ label, ...props }: MetricCardProps) {
  const locale = useLabLocale();
  const localizedLabel = typeof label === 'string' ? translateLabText(label, locale) : label;
  return <BaseMetricCard {...props} label={localizedLabel} />;
}

export function Badge({ children, ...props }: BadgeProps) {
  const locale = useLabLocale();
  return <BaseBadge {...props}>{translateNode(children, locale)}</BaseBadge>;
}

export function NativeSelect({ children, ...props }: NativeSelectProps) {
  const locale = useLabLocale();
  if (locale !== 'ko') {
    return <BaseNativeSelect {...props}>{children}</BaseNativeSelect>;
  }
  const localizedChildren = Children.map(children, (child) => {
    if (isValidElement<{ children?: ReactNode }>(child) && typeof child.props.children === 'string') {
      return cloneElement(child, undefined, translateLabText(child.props.children, locale));
    }
    return child;
  });
  return <BaseNativeSelect {...props}>{localizedChildren}</BaseNativeSelect>;
}

export { DockTabs, MetricGrid };
export type { DockTabProps, InspectorSectionProps, MetricCardProps };
