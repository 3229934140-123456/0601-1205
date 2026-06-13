async function runTests() {
  const baseUrl = process.env.API_BASE_URL || 'http://localhost:3000';

  console.log('\n╔══════════════════════════════════════════════════════════╗');
  console.log('║  IoT 日志分析平台 API 功能测试                           ║');
  console.log('╚══════════════════════════════════════════════════════════╝\n');

  const results = [];

  const test = async (name, fn) => {
    const start = Date.now();
    try {
      await fn();
      const duration = Date.now() - start;
      console.log(`  ✓ PASS  ${name} (${duration}ms)`);
      results.push({ name, passed: true, duration });
    } catch (err) {
      const duration = Date.now() - start;
      console.log(`  ✗ FAIL  ${name} (${duration}ms)`);
      console.log(`     ↳ ${err.message}`);
      results.push({ name, passed: false, duration, error: err.message });
    }
  };

  const request = async (method, path, body = null, headers = {}) => {
    const url = `${baseUrl}${path}`;
    const opts = {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
    };
    if (body) opts.body = JSON.stringify(body);

    const res = await fetch(url, opts);
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${typeof data === 'object' ? JSON.stringify(data) : data}`);
    }
    return { status: res.status, data, headers: Object.fromEntries(res.headers.entries()) };
  };

  const deviceId1 = `TEST_DEVICE_${Date.now()}_A`;
  const deviceId2 = `TEST_DEVICE_${Date.now()}_B`;
  let logId1 = null;
  let logId2 = null;
  let subscriptionId = null;
  let alertId = null;
  const sampleTraceId = `trace_${Date.now()}`;

  console.log('【一】健康检查 & API 入口');
  await test('健康检查接口', async () => {
    const res = await request('GET', '/health');
    if (!res.data?.success || res.data?.data?.status !== 'ok') throw new Error('健康检查返回异常');
  });

  await test('API 入口信息', async () => {
    const res = await request('GET', '/api');
    if (!res.data?.success) throw new Error('API 入口返回异常');
  });

  console.log('\n【二】日志写入接口');

  await test('单条日志写入 (INFO级别)', async () => {
    const res = await request('POST', '/api/logs', {
      deviceId: deviceId1,
      deviceName: '温度传感器-01',
      deviceType: 'sensor',
      level: 'INFO',
      message: '设备启动成功，固件版本 v2.3.1',
      source: 'system.boot',
      eventCode: 'BOOT_OK',
      payload: { firmware: 'v2.3.1', temp: 24.5 },
      tags: ['boot', 'init'],
      traceId: sampleTraceId,
    });
    if (!res.data?.success) throw new Error('写入失败');
    logId1 = res.data?.data?.id;
  });

  await test('单条日志写入 (ERROR级别)', async () => {
    const res = await request('POST', '/api/logs', {
      deviceId: deviceId1,
      deviceName: '温度传感器-01',
      deviceType: 'sensor',
      level: 'ERROR',
      timestamp: new Date(Date.now() - 60000).toISOString(),
      message: '读取传感器数据失败: TimeoutError after 3000ms',
      source: 'sensor.read',
      eventCode: 'SENSOR_TIMEOUT',
      stackTrace: 'Error: TimeoutError\n    at Sensor.read (sensor.js:42:15)\n    at <anonymous>',
      payload: { register: '0x23', expected: 32 },
      tags: ['sensor', 'timeout'],
      traceId: sampleTraceId,
    });
    if (!res.data?.success) throw new Error('写入失败');
    logId2 = res.data?.data?.id;
  });

  await test('单条日志写入 (WARN级别)', async () => {
    await request('POST', '/api/logs', {
      deviceId: deviceId2,
      deviceName: '网关设备-02',
      deviceType: 'gateway',
      level: 'WARN',
      message: '内存使用率超过85%，建议清理',
      eventCode: 'MEM_HIGH',
      payload: { usage: 87.3, total: 1024, used: 894 },
    });
  });

  await test('单条日志写入 (FATAL级别)', async () => {
    await request('POST', '/api/logs', {
      deviceId: deviceId1,
      level: 'FATAL',
      message: '设备固件校验失败，无法启动: InvalidFCSException',
      eventCode: 'FW_CHECK_FAIL',
      source: 'firmware.verify',
    });
  });

  await test('批量写入日志 (100条)', async () => {
    const logs = [];
    for (let i = 0; i < 100; i++) {
      const lvl = ['DEBUG', 'INFO', 'INFO', 'INFO', 'WARN', 'ERROR'][i % 6];
      logs.push({
        deviceId: i % 3 === 0 ? deviceId1 : deviceId2,
        level: lvl,
        message: `批量测试日志 #${i}: ${lvl} - operation completed`,
        eventCode: lvl === 'ERROR' ? 'ERR_BATCH' : 'OP_OK',
        tags: ['batch', `index_${i}`],
      });
    }
    const res = await request('POST', '/api/logs/batch', { logs });
    if (!res.data?.success || res.data?.data?.inserted !== 100) {
      throw new Error(`批量写入数量不符: ${res.data?.data?.inserted}`);
    }
  });

  console.log('\n【三】日志查询接口');

  await test('分页查询全部日志', async () => {
    const res = await request('GET', '/api/logs/search?page=1&pageSize=10');
    if (!res.data?.success) throw new Error('查询失败');
    if (!res.data?.pagination) throw new Error('缺少分页信息');
  });

  await test('按设备号查询', async () => {
    const res = await request('GET', `/api/logs/search?deviceIdExact=${deviceId1}&pageSize=5`);
    if (!res.data?.success) throw new Error('查询失败');
  });

  await test('按级别筛选 (ERROR+FATAL)', async () => {
    const res = await request('GET', '/api/logs/search?level=ERROR,FATAL&pageSize=20');
    if (!res.data?.success) throw new Error('查询失败');
  });

  await test('关键词搜索 (Timeout)', async () => {
    const res = await request('GET', '/api/logs/search?keyword=Timeout&pageSize=10');
    if (!res.data?.success) throw new Error('查询失败');
  });

  await test('按时间段筛选 (近1小时)', async () => {
    const startTime = new Date(Date.now() - 3600000).toISOString();
    const endTime = new Date().toISOString();
    const res = await request('GET', `/api/logs/search?startTime=${encodeURIComponent(startTime)}&endTime=${encodeURIComponent(endTime)}`);
    if (!res.data?.success) throw new Error('查询失败');
  });

  await test('按事件编码查询', async () => {
    const res = await request('GET', '/api/logs/search?eventCode=SENSOR_TIMEOUT');
    if (!res.data?.success) throw new Error('查询失败');
  });

  await test('组合条件查询 (设备+级别+关键词)', async () => {
    const res = await request('GET', `/api/logs/search?deviceIdExact=${deviceId1}&level=ERROR,FATAL&keyword=传感器`);
    if (!res.data?.success) throw new Error('查询失败');
  });

  console.log('\n【四】日志详情 & 备注功能');

  if (logId1) {
    await test('根据ID获取日志详情', async () => {
      const res = await request('GET', `/api/logs/${logId1}`);
      if (!res.data?.success) throw new Error('查询失败');
    });

    await test('给日志添加处理备注', async () => {
      const res = await request('PATCH', `/api/logs/${logId1}/note`, {
        note: '经排查为网络波动导致，已联系现场运维人员确认设备正常。',
        author: 'admin_zhang',
        resolved: true,
      });
      if (!res.data?.success) throw new Error('备注更新失败');
      if (res.data?.data?.resolved !== true) throw new Error('resolved 未生效');
    });
  }

  await test('批量标记日志已处理', async () => {
    const searchRes = await request('GET', `/api/logs/search?deviceIdExact=${deviceId2}&level=WARN&pageSize=3`);
    const ids = (searchRes.data?.items || []).map((x) => x._id);
    if (ids.length >= 2) {
      const res = await request('PATCH', '/api/logs/resolve/batch', {
        ids: ids.slice(0, 2),
        resolved: true,
        note: '批量处理: 已清理缓存',
        author: 'system',
      });
      if (!res.data?.success) throw new Error('批量处理失败');
    }
  });

  console.log('\n【五】设备管理 & 追踪接口');

  await test('查询设备列表', async () => {
    const res = await request('GET', '/api/devices?page=1&pageSize=10');
    if (!res.data?.success) throw new Error('查询失败');
  });

  await test('根据ID获取设备详情', async () => {
    const res = await request('GET', `/api/devices/${deviceId1}`);
    if (!res.data?.success) throw new Error('查询失败');
  });

  await test('设备事件链 (时间线)', async () => {
    const res = await request('GET', `/api/devices/${deviceId1}/event-chain?page=1&pageSize=20`);
    if (!res.data?.success) throw new Error('查询失败');
    if (!res.data?.data?.levelBreakdown) throw new Error('缺少级别统计');
  });

  await test('设备事件链 (筛选 ERROR级别)', async () => {
    const res = await request('GET', `/api/devices/${deviceId1}/event-chain?minLevel=ERROR`);
    if (!res.data?.success) throw new Error('查询失败');
  });

  await test('查询各设备日志量', async () => {
    const res = await request('GET', '/api/devices/log-volume?topN=10');
    if (!res.data?.success) throw new Error('查询失败');
    if (!res.data?.data?.summary) throw new Error('缺少汇总数据');
  });

  await test('更新设备信息', async () => {
    const res = await request('PATCH', `/api/devices/${deviceId1}`, {
      location: '上海-机房A-03号柜',
      firmwareVersion: 'v2.3.1',
      metadata: { group: 'temperature_zone1', maintainer: 'team_a' },
    });
    if (!res.data?.success) throw new Error('更新失败');
  });

  console.log('\n【六】告警订阅接口');

  await test('创建告警订阅 (ERROR级别阈值)', async () => {
    const res = await request('POST', '/api/alerts/subscriptions', {
      name: '设备ERROR日志超限告警',
      description: '当任意设备1小时内出现5条以上ERROR/FATAL日志时触发告警',
      enabled: true,
      scope: 'global',
      scopeValues: [],
      trigger: {
        type: 'frequency',
        level: 'ERROR',
        threshold: 3,
        windowMs: 3600000,
      },
      channels: [
        { type: 'internal', enabled: true },
        { type: 'webhook', endpoint: 'https://example.com/webhook/alert', enabled: true, config: {} },
      ],
      notifyIntervalMs: 300000,
    });
    if (!res.data?.success) throw new Error('创建失败');
    subscriptionId = res.data?.data?.subscriptionId;
  });

  await test('创建事件编码告警订阅', async () => {
    await request('POST', '/api/alerts/subscriptions', {
      name: 'SENSOR_TIMEOUT 告警',
      description: '传感器超时事件监控',
      enabled: true,
      scope: 'deviceType',
      scopeValues: ['sensor'],
      trigger: {
        type: 'eventCode',
        eventCodes: ['SENSOR_TIMEOUT', 'FW_CHECK_FAIL'],
        threshold: 1,
        windowMs: 1800000,
      },
      channels: [{ type: 'internal', enabled: true }],
    });
  });

  await test('查询订阅列表', async () => {
    const res = await request('GET', '/api/alerts/subscriptions?page=1&pageSize=10');
    if (!res.data?.success) throw new Error('查询失败');
  });

  if (subscriptionId) {
    await test('获取订阅详情', async () => {
      const res = await request('GET', `/api/alerts/subscriptions/${subscriptionId}`);
      if (!res.data?.success) throw new Error('查询失败');
    });

    await test('更新订阅配置', async () => {
      const res = await request('PATCH', `/api/alerts/subscriptions/${subscriptionId}`, {
        name: '设备ERROR日志超限告警 (已调整)',
        notifyIntervalMs: 600000,
      });
      if (!res.data?.success) throw new Error('更新失败');
    });
  }

  await test('手动触发告警检查', async () => {
    const res = await request('POST', '/api/alerts/check', {});
    if (!res.data?.success) throw new Error('检查失败');
  });

  await test('查询告警记录列表', async () => {
    const res = await request('GET', '/api/alerts/records?page=1&pageSize=10');
    if (!res.data?.success) throw new Error('查询失败');
    const records = res.data?.items || [];
    if (records.length > 0) {
      alertId = records[0].alertId;
    }
  });

  if (alertId) {
    await test('更新告警状态 (确认)', async () => {
      const res = await request('PATCH', `/api/alerts/records/${alertId}/status`, {
        status: 'acknowledged',
        note: '运维人员已确认，正在排查',
        user: 'admin_li',
      });
      if (!res.data?.success) throw new Error('更新失败');
    });
  }

  console.log('\n【七】统计汇总接口');

  await test('总览统计数据', async () => {
    const res = await request('GET', '/api/stats/overview');
    if (!res.data?.success) throw new Error('查询失败');
    if (!res.data?.data?.counts) throw new Error('缺少 counts 字段');
    if (!res.data?.data?.levelBreakdown) throw new Error('缺少 levelBreakdown');
  });

  await test('错误类型聚合统计', async () => {
    const res = await request('GET', '/api/stats/errors/aggregate?topN=20');
    if (!res.data?.success) throw new Error('查询失败');
    if (!res.data?.data?.byEventCode) throw new Error('缺少 byEventCode');
    if (!res.data?.data?.byMessagePattern) throw new Error('缺少 byMessagePattern');
  });

  await test('生成日统计数据 (今日)', async () => {
    const res = await request('POST', '/api/stats/daily/generate');
    if (!res.data?.success) throw new Error('生成失败');
  });

  await test('日统计查询 (近7天)', async () => {
    const res = await request('GET', '/api/stats/daily?days=7');
    if (!res.data?.success) throw new Error('查询失败');
    if (!res.data?.data?.summary) throw new Error('缺少 summary');
  });

  await test('设备日志量排行', async () => {
    const res = await request('GET', '/api/stats/devices/ranking?topN=10&sortBy=errorCount');
    if (!res.data?.success) throw new Error('查询失败');
    if (!res.data?.data?.ranking) throw new Error('缺少 ranking');
  });

  console.log('\n【八】导出 & 排查片段下载');

  await test('导出查询结果为 JSON (前10条)', async () => {
    const res = await request('GET', `/api/logs/search?deviceIdExact=${deviceId1}&pageSize=5`);
    if (!res.data?.success) throw new Error('预备查询失败');
    const exportRes = await fetch(`${baseUrl}/api/export/json?deviceIdExact=${deviceId1}&limit=10`);
    if (!exportRes.ok) throw new Error(`导出 HTTP ${exportRes.status}`);
    const disposition = exportRes.headers.get('content-disposition');
    if (!disposition || !disposition.includes('.json')) throw new Error('响应头缺少附件信息');
  });

  await test('导出查询结果为 CSV (前10条)', async () => {
    const exportRes = await fetch(`${baseUrl}/api/export/csv?deviceIdExact=${deviceId2}&limit=10`);
    if (!exportRes.ok) throw new Error(`导出 HTTP ${exportRes.status}`);
  });

  if (logId2) {
    await test('生成可下载的排查片段 (按日志ID)', async () => {
      const exportRes = await fetch(`${baseUrl}/api/export/troubleshoot/log/${logId2}?windowMinutes=60`);
      if (!exportRes.ok) throw new Error(`生成片段 HTTP ${exportRes.status}`);
      const disposition = exportRes.headers.get('content-disposition');
      if (!disposition || !disposition.includes('.log')) throw new Error('未返回 .log 文件');
      const content = await exportRes.text();
      if (!content.includes('时间线')) throw new Error('片段内容不完整');
    });
  }

  await test('生成可下载的排查片段 (按 Trace ID)', async () => {
    const exportRes = await fetch(`${baseUrl}/api/export/troubleshoot/trace/${sampleTraceId}?windowMinutes=120`);
    if (!exportRes.ok) throw new Error(`生成片段 HTTP ${exportRes.status}`);
  });

  if (subscriptionId) {
    await test('删除告警订阅', async () => {
      const res = await request('DELETE', `/api/alerts/subscriptions/${subscriptionId}`);
      if (!res.data?.success) throw new Error('删除失败');
    });
  }

  console.log('\n╔══════════════════════════════════════════════════════════╗');
  console.log('║  测试结果汇总                                             ║');
  console.log('╠══════════════════════════════════════════════════════════╣');
  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  const total = results.length;
  console.log(`║  总计: ${String(total).padEnd(3)}   通过: ${String(passed).padEnd(3)}   失败: ${String(failed).padEnd(3)}                        ║`);
  if (failed === 0) {
    console.log('║  ✨ 全部接口测试通过！                                     ║');
  } else {
    console.log(`║  ⚠ 有 ${failed} 个测试失败，请检查相关功能                      ║`);
  }
  console.log('╚══════════════════════════════════════════════════════════╝\n');

  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error('\n测试运行异常:', err);
  process.exit(1);
});
