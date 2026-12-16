import React from 'react';
import Sinon from 'sinon';
import { expect } from 'chai';
import { render, screen, cleanup } from '@mongodb-js/testing-library-compass';

import {
  setComboboxValue,
  setInputElementValueByRole,
  setSelectValue,
} from '../../../../../test/form-helper';
import { SAMPLE_FIELDS } from '../../../../../test/sample-fields';
import { SINGLE_SELECT_LABEL } from '../field-combobox';
import type {
  MatchConditionFormProps,
  CreateConditionFn,
} from './match-condition-form';
import Condition, {
  LABELS,
  TEST_IDS,
  makeCreateCondition,
} from './match-condition-form';

const renderCondition = (props: Partial<MatchConditionFormProps>) => {
  const condition = props.condition ?? makeCreateCondition()();
  render(
    <Condition
      fields={SAMPLE_FIELDS}
      condition={condition}
      onConditionChange={Sinon.spy()}
      {...props}
    />
  );
};

describe('condition', function () {
  let createCondition: CreateConditionFn;

  beforeEach(function () {
    createCondition = makeCreateCondition();
  });

  afterEach(cleanup);

  describe('#helpers - createCondition', function () {
    it('should return a condition object with an incremental id', function () {
      expect(createCondition().id).to.equal(1);
      expect(createCondition().id).to.equal(2);
    });

    it('should return a an empty condition object when no data is provided', function () {
      expect(createCondition()).to.deep.equal({
        id: 1,
        field: '',
        operator: '$eq',
        value: '',
        bsonType: 'String',
      });
    });

    it('should return a condition object with partial data applied to it', function () {
      expect(createCondition({ field: 'name' }).field).equal('name');
      expect(createCondition({ operator: '$ne' }).operator).equal('$ne');
      expect(createCondition({ value: 'Compass' }).value).equal('Compass');
      expect(createCondition({ bsonType: 'ObjectId' }).bsonType).equal(
        'ObjectId'
      );
    });
  });

  describe('#component', function () {
    it('should render a set of fields and controls for a condition', function () {
      const condition = createCondition();
      renderCondition({ condition });
      expect(screen.getByLabelText(new RegExp(SINGLE_SELECT_LABEL, 'i'))).to
        .exist;
      expect(screen.getByRole('button', { name: 'Select an operator, =' })).to
        .exist;
      expect(screen.getByRole('textbox', { name: LABELS.valueInput })).to.exist;
      expect(screen.getByRole('button', { name: 'Select a type, String' })).to
        .exist;
    });

    it('should call onConditionChange with updated condition when a field is selected', async function () {
      const condition = createCondition();
      const onChangeSpy = Sinon.spy();
      renderCondition({ condition, onConditionChange: onChangeSpy });

      const conditionContainer = screen.getByTestId(
        TEST_IDS.condition(condition.id)
      );

      await setComboboxValue(
        new RegExp(SINGLE_SELECT_LABEL, 'i'),
        '_id',
        conditionContainer
      );
      expect(onChangeSpy.lastCall).to.be.calledWithExactly({
        ...condition,
        field: '_id',
        bsonType: 'ObjectId',
      });

      await setComboboxValue(
        new RegExp(SINGLE_SELECT_LABEL, 'i'),
        'age',
        conditionContainer
      );
      expect(onChangeSpy.lastCall).to.be.calledWithExactly({
        ...condition,
        field: 'age',
        bsonType: 'Double',
      });
    });

    it('should call onConditionChange with updated condition when an operator is selected', async function () {
      const condition = createCondition();
      const onChangeSpy = Sinon.spy();
      renderCondition({ condition, onConditionChange: onChangeSpy });

      const conditionContainer = screen.getByTestId(
        TEST_IDS.condition(condition.id)
      );

      await setSelectValue(
        new RegExp(LABELS.operatorSelect, 'i'),
        '!=',
        conditionContainer
      );
      expect(onChangeSpy.lastCall).to.be.calledWithExactly({
        ...condition,
        operator: '$ne',
      });

      await setSelectValue(
        new RegExp(LABELS.operatorSelect, 'i'),
        '>=',
        conditionContainer
      );
      expect(onChangeSpy.lastCall).to.be.calledWithExactly({
        ...condition,
        operator: '$gte',
      });
    });

    it('should call onConditionChange with updated condition when a value is typed', function () {
      const condition = createCondition();
      const onChangeSpy = Sinon.spy();
      renderCondition({ condition, onConditionChange: onChangeSpy });

      const conditionContainer = screen.getByTestId(
        TEST_IDS.condition(condition.id)
      );

      setInputElementValueByRole(
        'textbox',
        LABELS.valueInput,
        'Compass',
        conditionContainer
      );
      // Need to do this because input's value is bound to prop and that is not
      // getting updated
      const value = onChangeSpy
        .getCalls()
        .map(({ args }) => {
          const condition = args[0];
          return condition.value;
        })
        .join('');
      expect(value).to.equal('Compass');
    });

    it('should call onConditionChange with updated condition when a type is selected', async function () {
      const condition = createCondition();
      const onChangeSpy = Sinon.spy();
      renderCondition({ condition, onConditionChange: onChangeSpy });

      const conditionContainer = screen.getByTestId(
        TEST_IDS.condition(condition.id)
      );

      await setSelectValue(
        new RegExp(LABELS.typeSelect, 'i'),
        'Double',
        conditionContainer
      );
      expect(onChangeSpy).to.be.calledWithExactly({
        ...condition,
        bsonType: 'Double',
      });
    });
  });
});
