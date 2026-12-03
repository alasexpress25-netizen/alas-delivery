import React, { useState } from 'react';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { useToast } from '@/components/ui/use-toast';
import { useNavigate } from 'react-router-dom';
import { Lock, CheckCircle2, Loader2 } from 'lucide-react';
import { useSettings } from '@/contexts/SettingsContext';

const UpdatePassword = () => {
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();
  const navigate = useNavigate();
  const { t } = useSettings();

  const handleUpdate = async (e) => {
    e.preventDefault();
    setLoading(true);

    try {
      const { error } = await supabase.auth.updateUser({ password: password });

      if (error) throw error;

      toast({
        title: t('password_updated'),
        description: t('password_changed_redirecting'),
        className: "bg-green-50 border-green-200",
      });

      // Give user a moment to read the success message
      setTimeout(() => {
        navigate('/');
      }, 2000);

    } catch (error) {
      toast({
        variant: "destructive",
        title: t('error'),
        description: error.message || t('password_update_failed'),
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-white p-4">
      <Card className="w-full max-w-md shadow-lg border-slate-200 bg-white">
        <CardHeader className="space-y-1 bg-white">
          <div className="flex justify-center mb-4">
            <div className="w-12 h-12 bg-blue-100 rounded-full flex items-center justify-center">
              <Lock className="w-6 h-6 text-blue-600" />
            </div>
          </div>
          <CardTitle className="text-2xl text-center font-bold text-slate-900">{t('reset_password_title')}</CardTitle>
          <CardDescription className="text-center text-slate-500">
            {t('reset_password_description')}
          </CardDescription>
        </CardHeader>
        <CardContent className="bg-white">
          <form onSubmit={handleUpdate} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="password" className="text-slate-900">{t('new_password')}</Label>
              <Input
                id="password"
                type="password"
                placeholder={t('enter_new_password')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                className="border-slate-300 text-slate-900 bg-white" 
              />
            </div>
            <Button type="submit" className="w-full bg-blue-600 hover:bg-blue-700" disabled={loading}>
              {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
              {t('update_password')}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
};

export default UpdatePassword;