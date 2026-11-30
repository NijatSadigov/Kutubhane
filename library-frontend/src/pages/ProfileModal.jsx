import { useState, useEffect, useContext } from 'react';
import api from '../api/axios';
import Modal from '../components/Modal';
import { AuthContext } from '../context/AuthContext';
import { useTranslation } from '../i18n/LanguageContext';
import { displayName, displaySurname, givenName } from '../personName';
import { User as UserIcon, Eye, EyeOff } from 'lucide-react';

const ProfileModal = ({ isOpen, onClose }) => {
    const { user, refreshUser } = useContext(AuthContext);
    const { t } = useTranslation();

    const [form, setForm] = useState({
        name: '', surname: '', email: '', new_password: '', current_password: '',
    });
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        if (isOpen) {
            setForm({
                name: givenName(user),
                surname: displaySurname(user),
                email: user?.email || '',
                new_password: '',
                current_password: '',
            });
        }
    }, [isOpen, user]);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
            await api.put('/profile', {
                name: form.name,
                surname: form.surname,
                email: form.email,
                new_password: form.new_password,
                current_password: form.current_password,
            });
            await refreshUser();
            alert(t('profile.saved'));
            onClose();
        } catch (err) {
            alert((t('profile.saveFailed')) + ': ' + (err.response?.data?.error || 'Error'));
        } finally {
            setBusy(false);
        }
    };

    const input = "w-full border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 p-2 rounded text-gray-900 dark:text-white";
    const label = "block text-[11px] font-bold text-gray-500 dark:text-gray-400 mb-1";

    return (
        <Modal isOpen={isOpen} onClose={onClose} title={t('profile.title')}>
            <form onSubmit={handleSubmit} className="space-y-4">
                <div className="flex items-center gap-3 pb-2">
                    <div className="w-12 h-12 rounded-full bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 flex items-center justify-center font-bold uppercase text-lg">
                        {displayName(user)?.charAt(0) || <UserIcon size={20} />}
                    </div>
                    <div>
                        <p className="text-sm font-bold text-gray-800 dark:text-gray-100">{displayName(user) || user?.email}</p>
                        <p className="text-[11px] text-gray-500 dark:text-gray-400">{t('profile.roleLabel')}: {t(`role.${user?.role}`)}</p>
                    </div>
                </div>

                {/* Two boxes, not one. The name is stored whole and the surname
                    alongside it for sorting — see models/names.go — so leaving
                    the second box empty is allowed and keeps the behaviour this
                    dialog had before it existed.

                    A platform admin gets these too now. They used to be hidden
                    from one, because there was no row for the answer to go in. */}
                <div className="flex gap-3">
                    <div className="flex-1">
                        <label className={label}>{t('profile.givenName')}</label>
                        <input type="text" className={input} value={form.name}
                            onChange={e => setForm({ ...form, name: e.target.value })} />
                    </div>
                    <div className="flex-1">
                        <label className={label}>{t('profile.surname')}</label>
                        <input type="text" className={input} value={form.surname}
                            onChange={e => setForm({ ...form, surname: e.target.value })} />
                    </div>
                </div>

                <div>
                    <label className={label}>{t('profile.email')}</label>
                    <input type="email" className={input} value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} required />
                </div>

                <div>
                    <label className={label}>{t('profile.newPassword')}</label>
                    <Secret className={input} value={form.new_password} placeholder="••••••••"
                        onChange={e => setForm({ ...form, new_password: e.target.value })} t={t} />
                    <span className="text-[11px] text-gray-400 mt-1 block">{t('profile.newPasswordHint')}</span>
                </div>

                <div className="border-t border-gray-100 dark:border-gray-800 pt-4">
                    <label className={label}>{t('profile.currentPassword')}</label>
                    <Secret className={input} value={form.current_password} placeholder="••••••••" required
                        onChange={e => setForm({ ...form, current_password: e.target.value })} t={t} />
                    <span className="text-[11px] text-gray-400 mt-1 block">{t('profile.currentPasswordHint')}</span>
                </div>

                <button disabled={busy} className="w-full bg-[#1B9DD9] hover:bg-[#1580B5] disabled:opacity-50 text-white py-2 rounded font-bold transition-colors">
                    {busy ? t('common.loading') : t('profile.save')}
                </button>
            </form>
        </Modal>
    );
};

// A password field you can read back.
//
// Both of this dialog's password boxes have one. The new password because a
// typo in it locks you out of your own account until somebody with server
// access runs cmd/resetpassword, and the current one because getting it wrong
// is the single most common reason the save fails with nothing changed.
//
// Hidden on every mount, and `type="button"` so the toggle does not submit the
// form it sits in.
const Secret = ({ className, t, ...rest }) => {
    const [shown, setShown] = useState(false);
    return (
        <span className="relative block">
            <input {...rest} type={shown ? 'text' : 'password'} className={className + ' pr-10'} />
            <button
                type="button"
                onClick={() => setShown(v => !v)}
                title={t(shown ? 'common.hide' : 'common.show')}
                aria-label={t(shown ? 'common.hide' : 'common.show')}
                className="absolute right-0 top-0 bottom-0 w-10 flex items-center justify-center text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
            >
                {shown ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
        </span>
    );
};

export default ProfileModal;
