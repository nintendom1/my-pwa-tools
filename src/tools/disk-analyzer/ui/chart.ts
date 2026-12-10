// ECharts, tree-shaken to just the treemap. Loaded lazily by the Explorer tab.
import { TreemapChart } from 'echarts/charts';
import { TooltipComponent } from 'echarts/components';
import { init, use } from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';

use([TreemapChart, TooltipComponent, CanvasRenderer]);
export { init };
