import React, { useState } from 'react';
import { useApp } from '../../hooks/useApp';
import FormBuilder from '../ui/FormBuilder';

export default function CompanySetupModal({ initialStep = 1, onClose }) {
  const { S, mutateS, log, toast } = useApp();
  const [step, setStep] = useState(initialStep);
  const C = S.cfg;

  const handleSkip = () => {
    mutateS((curr) => ({
      ...curr,
      cfg: { ...curr.cfg, setup: 2 },
    }));
    if (onClose) onClose();
  };

  const handleLogoUpload = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (!/^image\//.test(f.type) || f.size > 3e5) {
      toast('Use an image under 300 KB');
      return;
    }
    const r = new FileReader(); 
    r.onload = () => {
      mutateS((curr) => ({
        ...curr,
        cfg: { ...curr.cfg, logo: r.result },
      }));
      toast('Logo added');
    };
    r.readAsDataURL(f);
  };

  const handleStep1 = (v) => {
    mutateS((curr) => ({
      ...curr,
      cfg: { ...curr.cfg, co: v.co, ac: v.ac },
    }));
    setStep(2);
  };

  const handleStep2 = (v) => {
    const parseList = (s) => [...new Set(s.split(',').map((x) => x.trim()).filter(Boolean))];
    const d = parseList(v.dp);
    const g = parseList(v.ds);
    if (!d.length || !g.length) {
      toast('Add at least one of each');
      return;
    }
    mutateS((curr) => ({
      ...curr,
      cfg: {
        ...curr.cfg,
        dep: [...new Set([...d, ...curr.users.map((u) => u.d)])],
        des: [...new Set([...g, ...curr.users.map((u) => u.g)])].filter(Boolean),
      },
    }));
    setStep(3);
  };

  const handleStep3 = (v) => {
    mutateS((curr) => ({
      ...curr,
      cfg: {
        ...curr.cfg,
        rd: +v.rd || 3,
        demo: +v.dm,
        setup: 1,
      },
    }));
    log('Completed the company setup');
    toast('Setup complete');
    if (onClose) onClose();
  };

  const skipFooter = (
    <p style={{ marginTop: '14px' }}>
      <button type="button" className="bt s" onClick={handleSkip}>
        Skip for now
      </button>{' '}
      <small>Step {step} of 3</small>
    </p>
  );

  if (step === 1) {
    return (
      <div>
        <small>Name and look</small>
        <label>Logo (optional)</label>
        <input type="file" accept="image/*" onChange={handleLogoUpload} />
        {C.logo ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '6px', marginBottom: '8px' }}>
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '8px',
                border: '1px solid var(--ln)',
                background: 'var(--bg)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '4px',
                overflow: 'hidden',
                flexShrink: 0,
              }}
            >
              <img
                src={C.logo}
                alt="Logo preview"
                style={{
                  maxWidth: '100%',
                  maxHeight: '100%',
                  width: 'auto',
                  height: 'auto',
                  objectFit: 'contain',
                  display: 'block',
                }}
              />
            </div>
            <small style={{ color: 'var(--mu)' }}>Logo preview</small>
          </div>
        ) : null}
        <FormBuilder
          fields={[
            ['Company name', 'co', 'text', C.co],
            [
              'Colour',
              'ac',
              'select',
              [
                ['#4a4cff', 'Blue'],
                ['#0f9d8a', 'Green'],
                ['#e0527a', 'Pink'],
                ['#f08a24', 'Orange'],
                ['#2b2d42', 'Dark'],
                ['#FCC232', 'Gold'],
                ['#FDCB5C', 'Amber'],
              ],
              C.ac || '#4a4cff',
            ],
          ]}
          submitText="Next"
          onSubmit={handleStep1}
        />
        {skipFooter}
      </div>
    );
  }

  if (step === 2) {
    return (
      <div>
        <small>Ones people already use stay in the list.</small>
        <FormBuilder
          fields={[
            ['Departments, separated by commas', 'dp', 'text', C.dep.join(', ')],
            ['Designations, separated by commas', 'ds', 'text', C.des.join(', ')],
          ]}
          submitText="Next"
          onSubmit={handleStep2}
        />
        {skipFooter}
      </div>
    );
  }

  return (
    <div>
      <small>You can change these later in Settings.</small>
      <FormBuilder
        fields={[
          ['Remind people this many days before a deadline', 'rd', 'number', C.rd],
          [
            'Show demo accounts on the login page',
            'dm',
            'select',
            [
              ['1', 'Yes (demo)'],
              ['0', 'No (real use)'],
            ],
            String(C.demo),
          ],
        ]}
        submitText="Finish setup"
        onSubmit={handleStep3}
      />
      {skipFooter}
    </div>
  );
}
