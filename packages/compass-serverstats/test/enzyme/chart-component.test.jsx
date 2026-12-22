import React from 'react';
import { expect } from 'chai';
import d3 from 'd3';
import { act, render, screen } from '@mongodb-js/testing-library-compass';
import ChartComponent from '../../src/components/chart-component';
import OpCountersStore from '../../src/stores/opcounters-store';

describe('<ChartComponent />', function () {
  context('when rendering the chart component', function () {
    it('renders the chart container', function () {
      const dispatcher = d3.dispatch('mouseover');
      render(
        <ChartComponent store={OpCountersStore} dispatcher={dispatcher} />
      );
      expect(screen.getByTestId('chart-component')).to.exist;
    });

    it('draws a new sample without animating the lines', function () {
      let onSample;
      const store = {
        listen(callback) {
          onSample = callback;
          return () => {};
        },
      };
      const { container } = render(
        <ChartComponent
          store={store}
          dispatcher={d3.dispatch(
            'mouseover',
            'updateoverlay',
            'mouseout',
            'newXValue'
          )}
          width={520}
          height={145}
        />
      );

      for (const seconds of [1, 2, 3]) {
        const times = Array.from({ length: seconds }, (_, i) => i);
        act(() => {
          onSample(null, {
            localTime: times.map((i) => new Date(i * 1000)),
            skip: times.map(() => false),
            dataSets: [{ line: 'insert', count: times, active: true }],
            yDomain: [0, 3],
            xLength: 60,
            labels: { title: 'operations', keys: ['insert'], yAxis: 'ops' },
            paused: false,
          });
        });
      }

      const line = container.querySelector('path.line');
      expect(line.getAttribute('d')).to.match(/^M/);
      expect(line.getAttribute('transform')).to.equal(null);
    });
  });
});
