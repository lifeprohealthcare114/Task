import React, { useState } from 'react';

export default function FormBuilder({ fields = [], submitText = 'Submit', submitLabel, onSubmit }) {
  const normalizedFields = fields.map((field) => {
    if (Array.isArray(field)) {
      const [label, name, type = 'text', optOrVal, selectedVal] = field;
      return {
        label,
        name,
        type,
        optOrVal,
        selectedVal,
        required: !(typeof type === 'string' && type.endsWith('?')),
      };
    }

    const type = field.type || 'text';
    return {
      label: field.label,
      name: field.name,
      type,
      optOrVal: field.options ?? field.defaultVal,
      selectedVal: field.value,
      required: field.required ?? !(typeof type === 'string' && type.endsWith('?')),
    };
  });

  const [formData, setFormData] = useState(() => {
    const initial = {};
    normalizedFields.forEach(({ name, type, optOrVal, selectedVal }) => {
      if (type === 'select') {
        const firstOption = normalizeOption(optOrVal?.[0]);
        const val = selectedVal !== undefined ? selectedVal : (firstOption ? firstOption.value : '');
        initial[name] = val;
      } else {
        initial[name] = optOrVal !== undefined && optOrVal !== null ? optOrVal : '';
      }
    });
    return initial;
  });

  const handleChange = (name, value) => {
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (onSubmit) {
      onSubmit(formData);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      {normalizedFields.map(({ label, name, type, optOrVal, required }, idx) => {
        const id = `f_${name}_${idx}`;
        const cleanType = typeof type === 'string' ? type.replace('?', '') : 'text';

        if (cleanType === 'select') {
          const options = Array.isArray(optOrVal) ? optOrVal : [];
          return (
            <React.Fragment key={name}>
              <label htmlFor={id}>{label}</label>
              <select
                id={id}
                name={name}
                value={formData[name] ?? ''}
                required={required}
                onChange={(e) => handleChange(name, e.target.value)}
              >
                {options.map((option, optionIndex) => {
                  const { value: optVal, label: optLabel } = normalizeOption(option);
                  return (
                  <option key={optVal ?? optionIndex} value={optVal ?? ''}>
                    {optLabel}
                  </option>
                  );
                })}
              </select>
            </React.Fragment>
          );
        }

        return (
          <React.Fragment key={name}>
            <label htmlFor={id}>{label}</label>
            <input
              id={id}
              name={name}
              type={cleanType}
              step={cleanType === 'number' ? 'any' : undefined}
              min={cleanType === 'number' ? 0 : undefined}
              autoComplete={
                cleanType === 'password'
                  ? name === 'o'
                    ? 'current-password'
                    : 'new-password'
                  : undefined
              }
              required={required}
              value={formData[name] ?? ''}
              onChange={(e) => handleChange(name, e.target.value)}
            />
          </React.Fragment>
        );
      })}
      <p>
        <button type="submit" className="bt">
          {submitLabel || submitText}
        </button>
      </p>
    </form>
  );
}

function normalizeOption(option) {
  if (Array.isArray(option)) return { value: option[0], label: option[1] };
  if (option && typeof option === 'object') {
    return { value: option.value, label: option.label ?? option.value };
  }
  return option == null ? { value: '', label: '' } : { value: option, label: option };
}
