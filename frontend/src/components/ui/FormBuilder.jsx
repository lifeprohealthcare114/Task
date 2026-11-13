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

  const [errors, setErrors] = useState({});

  const handleChange = (name, value) => {
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
  };

  const validate = () => {
    const errs = {};
    normalizedFields.forEach(({ label, name, type, required }) => {
      const val = formData[name];
      const cleanType = typeof type === 'string' ? type.replace('?', '') : 'text';

      if (required && (val === undefined || val === null || String(val).trim() === '')) {
        errs[name] = `${label || 'This field'} is required.`;
      } else if (cleanType === 'email' && val && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(val))) {
        errs[name] = 'Enter a valid email address.';
      } else if (cleanType === 'number' && val !== '' && Number(val) < 0) {
        errs[name] = 'Must be zero or greater.';
      }
    });

    // Check date pairs (start vs end/due)
    const startField = normalizedFields.find((f) => ['start', 'start_date'].includes(f.name));
    const dueField = normalizedFields.find((f) => ['end', 'due', 'due_date', 'deadline'].includes(f.name));
    if (startField && dueField && formData[startField.name] && formData[dueField.name]) {
      if (formData[dueField.name] < formData[startField.name]) {
        errs[dueField.name] = 'Must be on or after start date.';
      }
    }

    // Check password matching pairs
    if (formData.a !== undefined && formData.b !== undefined && formData.a !== formData.b) {
      errs.b = 'Passwords do not match.';
    }
    if (formData.password !== undefined && formData.confirmPassword !== undefined && formData.password !== formData.confirmPassword) {
      errs.confirmPassword = 'Passwords do not match.';
    }

    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!validate()) return;
    if (onSubmit) {
      onSubmit(formData);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate>
      {normalizedFields.map(({ label, name, type, optOrVal, required }, idx) => {
        const id = `f_${name}_${idx}`;
        const cleanType = typeof type === 'string' ? type.replace('?', '') : 'text';
        const fieldError = errors[name];

        if (cleanType === 'select') {
          const options = Array.isArray(optOrVal) ? optOrVal : [];
          return (
            <React.Fragment key={name}>
              <label htmlFor={id}>{label}</label>
              <select
                id={id}
                name={name}
                className={fieldError ? 'invalid' : ''}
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
              {fieldError && <span className="field-error" role="alert">{fieldError}</span>}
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
              className={fieldError ? 'invalid' : ''}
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
            {fieldError && <span className="field-error" role="alert">{fieldError}</span>}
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
