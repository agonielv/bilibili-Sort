export function summary(plan, state, complete) {
  const isolated = plan.isolated || [];
  const unknown = plan.unknown || 0;
  const verified = state.verified || 0;
  const count = n => n.toLocaleString('zh-CN') + ' 条';
  const scope = isolated.length ? '（另隔离 ' + isolated.length + ' 夹）' : '';
  return [
    ['原始收藏记录', count(plan.recordCount + unknown) + scope],
    [complete ? '成功移动' : '目标已核对', count(verified)],
    [complete ? '重复副本保留' : '计划保留副本', count(plan.retainedItems.length)],
    [complete ? '失效视频保留' : '计划保留失效', count(plan.skippedItems.length)],
    ['未核实记录', count(unknown + plan.itemCount - verified) +
      (isolated.length ? ' + 隔离夹约 ' + count(isolated.reduce((sum, f) => sum + f.count, 0)) : '')],
    ['复用来源预览', (state.reused || 0) + ' 个'],
    ['本轮移动请求', (state.moveRequests || 0) + ' 次'],
    ['新建目标夹', (state.created?.length || 0) + ' 个'],
    ['已改名收藏夹', (state.sourceRenamed?.length || 0) + ' 个'],
    ['私密中转夹', state.buffer?.title || '未使用'],
    ['顺序核对', verified === plan.itemCount ? '计划内通过' : '未完成'],
    ['来源归属核对', complete ? (plan.warning ? '仅已核实范围通过' : '全部通过') : '未完成']
  ];
}
